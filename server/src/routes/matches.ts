// Page match : présence (« J'y vais » / « Je suis au stade »), points de rendez-vous, salon.
// Tout est par couple (match, club) et réservé aux membres du club : un rendez-vous
// lisible par les supporters adverses serait un risque. Seul le nombre de présents est public.
import { Router, type Request, type Response } from 'express';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { attendance, club, guestAttendance, match, matchAlert, matchFollow, matchTrip, meetup, meetupVote, message, stadium, user } from '../db/schema';
import { currentSession, optionalSession, requireAuth } from '../middleware/requireAuth';
import { emitToRoom } from '../realtime';
import { goingCountOf, isActiveModerator, isMatchDay, matchForClub, membershipOf, rejectIfMuted } from '../services/matchRoom';
import { cleanSource } from '../services/audience';
import { activeGuest, claimedValues, cleanFirstName, GUEST_TOKEN_HEADER, guestByToken, guestsOf, guestsOpen, guestTokenHash, tooManyGuests } from '../services/guests';
import { isUuid } from '../utils/ids';
import { cleanBody } from './posts';
import { inBackground } from '../services/background';
import { logModeration } from '../services/moderationLog';
import { followsTrip, parseTrip, tripOf } from '../services/trip';
import { notifyTripUpdated } from '../services/tripNotifications';
import { notifyChatMessage, notifyMatchAlert, notifyMeetupCreated, notifyMeetupUpdated } from '../services/matchNotifications';

export const MESSAGE_MAX_LENGTH = 300;
export const PLACE_MAX_LENGTH = 120;
const HISTORY = 50;

export const matchesRouter = Router();

const lastMessage = new Map<string, number>();

// Paramètres communs : /api/matches/:matchId/... avec ?clubId= (lecture) ou { clubId } (écriture).
function ids(req: Request) {
  const matchId = req.params.matchId;
  const clubId = (req.query.clubId ?? (req.body as { clubId?: unknown } | undefined)?.clubId) as unknown;
  return isUuid(matchId) && isUuid(clubId) ? { matchId, clubId } : null;
}

async function attendees(matchId: string, clubId: string) {
  return db
    .select({ status: attendance.status, user: { id: user.id, name: user.name, image: user.image } })
    .from(attendance)
    .innerJoin(user, eq(attendance.userId, user.id))
    .where(and(eq(attendance.matchId, matchId), eq(attendance.clubId, clubId)))
    .orderBy(desc(attendance.updatedAt));
}

// Qui vient : supporters avec compte et invités (prénom seul). Le total additionne les deux.
async function presence(matchId: string, clubId: string) {
  const [people, guests] = await Promise.all([attendees(matchId, clubId), guestsOf(matchId, clubId)]);
  return { attendees: people, guests, goingCount: people.length + guests.length };
}

// État à jour pour l'appelant, et diffusé aux membres du salon.
export async function broadcastPresence(matchId: string, clubId: string) {
  const state = await presence(matchId, clubId);
  emitToRoom(matchId, clubId, 'presence:update', state);
  return state;
}

async function meetups(matchId: string, clubId: string, viewerId: string) {
  return db
    .select({
      id: meetup.id,
      placeName: meetup.placeName,
      lat: meetup.lat,
      lng: meetup.lng,
      meetAt: meetup.meetAt,
      createdBy: { id: user.id, name: user.name },
      votes: sql<number>`(select count(*)::int from ${meetupVote} where ${meetupVote.meetupId} = ${meetup.id})`,
      votedByMe: sql<boolean>`exists(select 1 from ${meetupVote} where ${meetupVote.meetupId} = ${meetup.id} and ${meetupVote.userId} = ${viewerId})`,
    })
    .from(meetup)
    .innerJoin(user, eq(meetup.createdBy, user.id))
    .where(and(eq(meetup.matchId, matchId), eq(meetup.clubId, clubId)))
    .orderBy(asc(meetup.meetAt));
}

// GET /api/matches/:matchId/room?clubId=… — tout l'état du salon pour ce supporter.
matchesRouter.get('/:matchId/room', async (req, res) => {
  const p = ids(req);
  if (!p) {
    res.status(404).json({ error: 'Salon introuvable.' });
    return;
  }
  const m = await matchForClub(p.matchId, p.clubId);
  if (!m) {
    res.status(404).json({ error: 'Salon introuvable.' });
    return;
  }

  const viewer = await optionalSession(req);
  const viewerId = viewer?.user.id ?? null;
  const membership = viewerId ? await membershipOf(viewerId, p.clubId) : null;

  const goingCount = await goingCountOf(p.matchId, p.clubId);
  const tokenHash = viewerId ? null : guestTokenHash(req.headers[GUEST_TOKEN_HEADER]);
  const mine = tokenHash ? await guestByToken(tokenHash, p.matchId, p.clubId) : null;

  const base = {
    match: { id: m.id, kickoffAt: m.kickoffAt, isMatchDay: isMatchDay(m.kickoffAt) },
    goingCount,
    // Infos de dernière minute : publiques (un supporter sans compte doit aussi savoir que le métro est fermé).
    alerts: await alerts(p.matchId, p.clubId),
    viewer: {
      userId: viewerId,
      signedIn: Boolean(viewerId),
      isMember: Boolean(membership),
      isModerator: isActiveModerator(membership),
      attendance: null as 'going' | 'at_stadium' | null,
      // Invité (sans compte) déjà déclaré depuis cet appareil.
      guest: mine?.guest ?? null,
      // Présence déjà passée sur un compte (connexion faite dans un autre navigateur).
      guestClaimed: mine?.claimed ?? false,
    },
  };

  if (!viewerId || !membership) {
    res.json({ ...base, attendees: [], guests: [], meetups: [], messages: [] });
    return;
  }

  const [who, points, recent] = await Promise.all([
    presence(p.matchId, p.clubId),
    meetups(p.matchId, p.clubId, viewerId),
    db
      .select({ id: message.id, body: message.body, createdAt: message.createdAt, author: { id: user.id, name: user.name, image: user.image } })
      .from(message)
      .innerJoin(user, eq(message.authorId, user.id))
      .where(and(eq(message.matchId, p.matchId), eq(message.clubId, p.clubId), isNull(message.deletedAt)))
      .orderBy(desc(message.createdAt))
      .limit(HISTORY),
  ]);

  base.viewer.attendance = who.attendees.find((a) => a.user.id === viewerId)?.status ?? null;
  res.json({ ...base, ...who, meetups: points, messages: recent.reverse() });
});

const ALERT_MAX_LENGTH = 200;
const ALERTS_MAX = 3;

async function alerts(matchId: string, clubId: string) {
  return db
    .select({ id: matchAlert.id, body: matchAlert.body, createdAt: matchAlert.createdAt })
    .from(matchAlert)
    .where(and(eq(matchAlert.matchId, matchId), eq(matchAlert.clubId, clubId)))
    .orderBy(desc(matchAlert.createdAt));
}

// POST /api/matches/:matchId/alerts { clubId, body } — modérateurs vérifiés ; 3 infos épinglées au plus.
matchesRouter.post('/:matchId/alerts', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const p = ids(req);
  const body = cleanBody((req.body ?? {}).body, ALERT_MAX_LENGTH);
  if (!p || !body) {
    res.status(400).json({ error: 'Écris l’info à épingler.' });
    return;
  }
  if (!(await matchForClub(p.matchId, p.clubId))) {
    res.status(404).json({ error: 'Salon introuvable.' });
    return;
  }
  if (!isActiveModerator(await membershipOf(me.id, p.clubId))) {
    res.status(403).json({ error: 'Seul un modérateur vérifié du club peut épingler une info.' });
    return;
  }
  if ((await alerts(p.matchId, p.clubId)).length >= ALERTS_MAX) {
    res.status(409).json({ error: 'Trois infos sont déjà épinglées : retire-en une d’abord.' });
    return;
  }
  await db.insert(matchAlert).values({ matchId: p.matchId, clubId: p.clubId, createdBy: me.id, body });
  await logModeration({ clubId: p.clubId, actorId: me.id, action: 'alert_posted', targetType: 'match', targetId: p.matchId, details: body });
  emitToRoom(p.matchId, p.clubId, 'alerts:update', null);
  const { matchId, clubId } = p;
  inBackground('Notification info épinglée', () => notifyMatchAlert({ matchId, clubId, createdBy: me.id, body }));
  res.status(201).json(await alerts(p.matchId, p.clubId));
});

// DELETE /api/matches/:matchId/alerts/:alertId?clubId= — modérateurs vérifiés.
matchesRouter.delete('/:matchId/alerts/:alertId', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const p = ids(req);
  const alertId = String(req.params.alertId);
  if (!p || !isUuid(alertId)) {
    res.status(404).json({ error: 'Info introuvable.' });
    return;
  }
  if (!isActiveModerator(await membershipOf(me.id, p.clubId))) {
    res.status(403).json({ error: 'Seul un modérateur vérifié du club peut retirer une info.' });
    return;
  }
  const removed = await db
    .delete(matchAlert)
    .where(and(eq(matchAlert.id, alertId), eq(matchAlert.matchId, p.matchId), eq(matchAlert.clubId, p.clubId)))
    .returning({ body: matchAlert.body });
  if (!removed.length) {
    res.status(404).json({ error: 'Info introuvable.' });
    return;
  }
  await logModeration({ clubId: p.clubId, actorId: me.id, action: 'alert_removed', targetType: 'match', targetId: p.matchId, details: removed[0].body });
  emitToRoom(p.matchId, p.clubId, 'alerts:update', null);
  res.json(await alerts(p.matchId, p.clubId));
});

// PUT /api/matches/:matchId/attendance { clubId, status: 'going' | 'at_stadium' } ; DELETE pour annuler.
matchesRouter.put('/:matchId/attendance', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const p = ids(req);
  const status = (req.body ?? {}).status as unknown;
  if (!p || (status !== 'going' && status !== 'at_stadium')) {
    res.status(400).json({ error: 'Requête invalide.' });
    return;
  }
  const m = await matchForClub(p.matchId, p.clubId);
  if (!m) {
    res.status(404).json({ error: 'Salon introuvable.' });
    return;
  }
  if (!(await membershipOf(me.id, p.clubId))) {
    res.status(403).json({ error: 'Réservé aux membres du club.' });
    return;
  }
  if (status === 'at_stadium' && !isMatchDay(m.kickoffAt)) {
    res.status(400).json({ error: '« Je suis au stade » n’est possible que le jour du match.' });
    return;
  }

  await db
    .insert(attendance)
    .values({ userId: me.id, matchId: p.matchId, clubId: p.clubId, status })
    .onConflictDoUpdate({ target: [attendance.userId, attendance.matchId], set: { status, clubId: p.clubId, updatedAt: new Date() } });

  // Déjà compté comme invité depuis cet appareil : le compte prend la place, pas de doublon.
  const tokenHash = guestTokenHash(req.headers[GUEST_TOKEN_HEADER]);
  if (tokenHash) {
    const replaced = await db
      .update(guestAttendance)
      .set(claimedValues())
      .where(and(eq(guestAttendance.tokenHash, tokenHash), eq(guestAttendance.matchId, p.matchId), activeGuest()))
      .returning({ clubId: guestAttendance.clubId });
    if (replaced.length && replaced[0].clubId !== p.clubId) await broadcastPresence(p.matchId, replaced[0].clubId);
  }
  res.json(await broadcastPresence(p.matchId, p.clubId));
});

matchesRouter.delete('/:matchId/attendance', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const p = ids(req);
  if (!p) {
    res.status(400).json({ error: 'Requête invalide.' });
    return;
  }
  await db.delete(attendance).where(and(eq(attendance.userId, me.id), eq(attendance.matchId, p.matchId)));
  res.json(await broadcastPresence(p.matchId, p.clubId));
});

// PUT /api/matches/:matchId/guest-attendance { clubId, firstName, source? } + en-tête X-Guest-Token — sans compte.
// L'invité ne reçoit que le total : ni salon, ni liste des présents, ni rendez-vous.
matchesRouter.put('/:matchId/guest-attendance', async (req, res) => {
  const p = ids(req);
  const input = (req.body ?? {}) as { firstName?: unknown; source?: unknown };
  const tokenHash = guestTokenHash(req.headers[GUEST_TOKEN_HEADER]);
  const firstName = cleanFirstName(input.firstName);
  if (!p || !tokenHash) {
    res.status(400).json({ error: 'Requête invalide.' });
    return;
  }
  if (!firstName) {
    res.status(422).json({ error: 'Écris un prénom (2 à 30 lettres).' });
    return;
  }
  const m = await matchForClub(p.matchId, p.clubId);
  if (!m) {
    res.status(404).json({ error: 'Salon introuvable.' });
    return;
  }
  if (!guestsOpen(m.kickoffAt)) {
    res.status(409).json({ error: 'Le match est terminé.' });
    return;
  }
  if (await optionalSession(req)) {
    res.status(409).json({ error: 'Tu es connecté : utilise « J’y vais » avec ton compte.' });
    return;
  }
  if (tooManyGuests(String(req.headers['cf-connecting-ip'] ?? req.ip ?? ''))) {
    res.status(429).json({ error: 'Trop de demandes. Réessaie dans quelques minutes.' });
    return;
  }

  const [before] = await db
    .select({ matchId: guestAttendance.matchId, clubId: guestAttendance.clubId, removedAt: guestAttendance.removedAt, claimedAt: guestAttendance.claimedAt })
    .from(guestAttendance)
    .where(eq(guestAttendance.tokenHash, tokenHash))
    .limit(1);
  // Un jeton ne sert qu'à un match ; retiré par un modérateur, il ne se réinscrit pas.
  if (before && (before.matchId !== p.matchId || before.removedAt)) {
    res.status(403).json({ error: 'Inscription impossible pour ce match.' });
    return;
  }
  if (before?.claimedAt) {
    res.status(410).json({ error: 'Ta présence est déjà sur ton compte : connecte-toi.' });
    return;
  }
  await db
    .insert(guestAttendance)
    .values({ matchId: p.matchId, clubId: p.clubId, firstName, tokenHash, source: cleanSource(input.source) })
    .onConflictDoUpdate({
      target: guestAttendance.tokenHash,
      set: { firstName, clubId: p.clubId },
      setWhere: and(eq(guestAttendance.matchId, p.matchId), activeGuest()),
    });
  if (before && before.clubId !== p.clubId) await broadcastPresence(p.matchId, before.clubId);
  const { goingCount } = await broadcastPresence(p.matchId, p.clubId);
  res.json({ goingCount, guest: (await guestByToken(tokenHash, p.matchId, p.clubId)).guest });
});

// DELETE : l'invité ne vient plus ; son prénom est effacé tout de suite.
matchesRouter.delete('/:matchId/guest-attendance', async (req, res) => {
  const p = ids(req);
  const tokenHash = guestTokenHash(req.headers[GUEST_TOKEN_HEADER]);
  if (!p || !tokenHash) {
    res.status(400).json({ error: 'Requête invalide.' });
    return;
  }
  const gone = await db
    .delete(guestAttendance)
    .where(
      and(
        eq(guestAttendance.tokenHash, tokenHash),
        eq(guestAttendance.matchId, p.matchId),
        eq(guestAttendance.clubId, p.clubId),
        activeGuest(),
      ),
    )
    .returning({ id: guestAttendance.id });
  const { goingCount } = gone.length ? await broadcastPresence(p.matchId, p.clubId) : await presence(p.matchId, p.clubId);
  res.json({ goingCount, guest: null });
});

// DELETE /api/matches/:matchId/guests/:guestId?clubId= — prénom déplacé retiré par un modérateur vérifié.
matchesRouter.delete('/:matchId/guests/:guestId', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const p = ids(req);
  const guestId = String(req.params.guestId);
  if (!p || !isUuid(guestId)) {
    res.status(404).json({ error: 'Invité introuvable.' });
    return;
  }
  if (!isActiveModerator(await membershipOf(me.id, p.clubId))) {
    res.status(403).json({ error: 'Seul un modérateur vérifié du club peut retirer un invité.' });
    return;
  }
  const removed = await db
    .update(guestAttendance)
    .set({ removedAt: new Date() })
    .where(and(eq(guestAttendance.id, guestId), eq(guestAttendance.matchId, p.matchId), eq(guestAttendance.clubId, p.clubId), activeGuest()))
    .returning({ id: guestAttendance.id });
  if (!removed.length) {
    res.status(404).json({ error: 'Invité introuvable.' });
    return;
  }
  // Le prénom n'entre pas au journal (gardé 12 mois) : il s'efface 30 jours après le match.
  await logModeration({ clubId: p.clubId, actorId: me.id, action: 'guest_removed', targetType: 'match', targetId: p.matchId });
  res.json(await broadcastPresence(p.matchId, p.clubId));
});

// POST /api/matches/:matchId/meetups { clubId, placeName, meetAt, lat?, lng? } — modérateurs vérifiés uniquement.
// Lieu et heure valides, salon existant, modérateur vérifié du club : sinon la réponse d'erreur est déjà envoyée.
async function checkMeetupInput(req: Request, res: Response, userId: string) {
  const p = ids(req);
  const input = (req.body ?? {}) as { placeName?: unknown; meetAt?: unknown; lat?: unknown; lng?: unknown };
  const placeName = cleanBody(input.placeName, PLACE_MAX_LENGTH);
  const meetAt = typeof input.meetAt === 'string' ? new Date(input.meetAt) : null;
  const lat = typeof input.lat === 'number' && Math.abs(input.lat) <= 90 ? input.lat : null;
  const lng = typeof input.lng === 'number' && Math.abs(input.lng) <= 180 ? input.lng : null;
  if (!p || !placeName || !meetAt || Number.isNaN(meetAt.getTime())) {
    res.status(400).json({ error: 'Indique un lieu et une heure.' });
    return null;
  }
  const m = await matchForClub(p.matchId, p.clubId);
  if (!m) {
    res.status(404).json({ error: 'Salon introuvable.' });
    return null;
  }
  if (!isActiveModerator(await membershipOf(userId, p.clubId))) {
    res.status(403).json({ error: 'Seul un modérateur vérifié du club peut fixer un rendez-vous.' });
    return null;
  }
  // Le rendez-vous doit tomber entre 2 jours avant et l'heure du coup d'envoi.
  const kickoff = m.kickoffAt.getTime();
  if (meetAt.getTime() > kickoff || meetAt.getTime() < kickoff - 48 * 3_600_000) {
    res.status(400).json({ error: 'Le rendez-vous doit être fixé avant le coup d’envoi (48 h max avant).' });
    return null;
  }
  return { p, placeName, meetAt, lat, lng };
}

matchesRouter.post('/:matchId/meetups', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const checked = await checkMeetupInput(req, res, me.id);
  if (!checked) return;
  const { p, placeName, meetAt, lat, lng } = checked;

  await db.insert(meetup).values({ matchId: p.matchId, clubId: p.clubId, createdBy: me.id, placeName, meetAt, lat, lng });
  const list = await meetups(p.matchId, p.clubId, me.id);
  emitToRoom(p.matchId, p.clubId, 'meetup:update', null);
  await logModeration({ clubId: p.clubId, actorId: me.id, action: 'meetup_created', targetType: 'match', targetId: p.matchId, details: `${placeName} · ${meetAt.toISOString()}` });
  const { matchId, clubId } = p;
  inBackground('Notification rendez-vous', () => notifyMeetupCreated({ matchId, clubId, createdBy: me.id, placeName, meetAt }));
  res.status(201).json(list);
});

async function findMeetup(matchId: string, clubId: string, meetupId: string) {
  if (!isUuid(meetupId)) return null;
  const [found] = await db
    .select()
    .from(meetup)
    .where(and(eq(meetup.id, meetupId), eq(meetup.matchId, matchId), eq(meetup.clubId, clubId)))
    .limit(1);
  return found ?? null;
}

// PATCH /api/matches/:matchId/meetups/:meetupId { clubId, placeName, meetAt } — modérateurs vérifiés du club.
// Lieu ou heure changés : les « OK » repartent de zéro, le rappel sera renvoyé, les présents sont prévenus.
matchesRouter.patch('/:matchId/meetups/:meetupId', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const checked = await checkMeetupInput(req, res, me.id);
  if (!checked) return;
  const { p, placeName, meetAt, lat, lng } = checked;
  const existing = await findMeetup(p.matchId, p.clubId, String(req.params.meetupId));
  if (!existing) {
    res.status(404).json({ error: 'Rendez-vous introuvable.' });
    return;
  }
  const changed = existing.placeName !== placeName || existing.meetAt.getTime() !== meetAt.getTime();
  if (changed) {
    await db.update(meetup).set({ placeName, meetAt, lat, lng, reminderSentAt: null }).where(eq(meetup.id, existing.id));
    await db.delete(meetupVote).where(eq(meetupVote.meetupId, existing.id));
    await logModeration({ clubId: p.clubId, actorId: me.id, action: 'meetup_updated', targetType: 'match', targetId: p.matchId, details: `${placeName} · ${meetAt.toISOString()}` });
    emitToRoom(p.matchId, p.clubId, 'meetup:update', null);
    const { matchId, clubId } = p;
    inBackground('Notification rendez-vous modifié', () => notifyMeetupUpdated({ matchId, clubId, updatedBy: me.id, placeName, meetAt }));
  }
  res.json(await meetups(p.matchId, p.clubId, me.id));
});

// DELETE /api/matches/:matchId/meetups/:meetupId?clubId= — modérateurs vérifiés du club.
matchesRouter.delete('/:matchId/meetups/:meetupId', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const p = ids(req);
  if (!p) {
    res.status(400).json({ error: 'Requête invalide.' });
    return;
  }
  const existing = await findMeetup(p.matchId, p.clubId, String(req.params.meetupId));
  if (!existing) {
    res.status(404).json({ error: 'Rendez-vous introuvable.' });
    return;
  }
  if (!isActiveModerator(await membershipOf(me.id, p.clubId))) {
    res.status(403).json({ error: 'Seul un modérateur vérifié du club peut supprimer un rendez-vous.' });
    return;
  }
  await db.delete(meetup).where(eq(meetup.id, existing.id));
  await logModeration({ clubId: p.clubId, actorId: me.id, action: 'meetup_deleted', targetType: 'match', targetId: p.matchId, details: existing.placeName });
  emitToRoom(p.matchId, p.clubId, 'meetup:update', null);
  res.json(await meetups(p.matchId, p.clubId, me.id));
});

// PUT / DELETE /api/matches/:matchId/meetups/:meetupId/vote { clubId } — « OK » des membres.
async function vote(req: Request, res: Response, on: boolean) {
  const { user: me } = currentSession(res);
  const p = ids(req);
  const meetupId = req.params.meetupId;
  if (!p || !isUuid(meetupId)) {
    res.status(400).json({ error: 'Requête invalide.' });
    return;
  }
  const [target] = await db
    .select({ id: meetup.id })
    .from(meetup)
    .where(and(eq(meetup.id, meetupId), eq(meetup.matchId, p.matchId), eq(meetup.clubId, p.clubId)))
    .limit(1);
  if (!target) {
    res.status(404).json({ error: 'Rendez-vous introuvable.' });
    return;
  }
  if (!(await membershipOf(me.id, p.clubId))) {
    res.status(403).json({ error: 'Réservé aux membres du club.' });
    return;
  }
  if (on) await db.insert(meetupVote).values({ meetupId, userId: me.id }).onConflictDoNothing();
  else await db.delete(meetupVote).where(and(eq(meetupVote.meetupId, meetupId), eq(meetupVote.userId, me.id)));

  emitToRoom(p.matchId, p.clubId, 'meetup:update', null);
  res.json(await meetups(p.matchId, p.clubId, me.id));
}
matchesRouter.put('/:matchId/meetups/:meetupId/vote', requireAuth, (req, res) => vote(req, res, true));
matchesRouter.delete('/:matchId/meetups/:meetupId/vote', requireAuth, (req, res) => vote(req, res, false));

// GET /api/matches/:matchId/meetups?clubId= — liste à jour (rechargée après un « meetup:update »).
matchesRouter.get('/:matchId/meetups', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const p = ids(req);
  if (!p) {
    res.status(400).json({ error: 'Requête invalide.' });
    return;
  }
  if (!(await membershipOf(me.id, p.clubId))) {
    res.status(403).json({ error: 'Réservé aux membres du club.' });
    return;
  }
  res.json(await meetups(p.matchId, p.clubId, me.id));
});

// POST /api/matches/:matchId/messages { clubId, body, clientId? } — écrire dans le salon (membres du club).
// `clientId` (choisi par l'app) rend l'envoi rejouable : après une coupure réseau, le même message
// renvoyé n'est enregistré et diffusé qu'une fois.
matchesRouter.post('/:matchId/messages', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const p = ids(req);
  const input = (req.body ?? {}) as { body?: unknown; clientId?: unknown };
  const body = cleanBody(input.body, MESSAGE_MAX_LENGTH);
  const clientId = typeof input.clientId === 'string' && /^[\w-]{8,64}$/.test(input.clientId) ? input.clientId : null;
  if (!p || !body) {
    res.status(400).json({ error: `Message entre 1 et ${MESSAGE_MAX_LENGTH} caractères.` });
    return;
  }
  if (!(await matchForClub(p.matchId, p.clubId))) {
    res.status(404).json({ error: 'Salon introuvable.' });
    return;
  }
  const writer = await membershipOf(me.id, p.clubId);
  if (!writer) {
    res.status(403).json({ error: 'Réservé aux membres du club.' });
    return;
  }
  if (rejectIfMuted(res, writer)) return;

  const author = { id: me.id, name: me.name, image: me.image ?? null };
  if (clientId) {
    const [already] = await db
      .select({ id: message.id, body: message.body, createdAt: message.createdAt })
      .from(message)
      .where(and(eq(message.authorId, me.id), eq(message.clientId, clientId)))
      .limit(1);
    if (already) {
      res.json({ ...already, clientId, author });
      return;
    }
  }

  const now = Date.now();
  if (now - (lastMessage.get(me.id) ?? 0) < 1_000) {
    res.status(429).json({ error: 'Doucement : un message par seconde.' });
    return;
  }
  lastMessage.set(me.id, now);

  const [created] = await db
    .insert(message)
    .values({ matchId: p.matchId, clubId: p.clubId, authorId: me.id, body, clientId })
    .onConflictDoNothing()
    .returning({ id: message.id, createdAt: message.createdAt });
  if (!created) {
    // Course entre deux renvois du même message : l'autre requête l'a déjà enregistré.
    res.status(409).json({ error: 'Message déjà reçu.' });
    return;
  }
  const payload = { id: created.id, body, createdAt: created.createdAt, clientId, author };
  emitToRoom(p.matchId, p.clubId, 'message:new', payload);
  const { matchId, clubId } = p;
  inBackground('Notification salon', () =>
    notifyChatMessage({ matchId, clubId, authorId: me.id, authorName: me.name || '—', body: body.slice(0, 120) }),
  );
  res.status(201).json(payload);
});

// DELETE /api/matches/:matchId/messages/:messageId?clubId — l'auteur ou un modérateur vérifié du club.
matchesRouter.delete('/:matchId/messages/:messageId', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const p = ids(req);
  const messageId = req.params.messageId;
  if (!p || !isUuid(messageId)) {
    res.status(404).json({ error: 'Message introuvable.' });
    return;
  }
  const [row] = await db
    .select({ id: message.id, authorId: message.authorId, body: message.body })
    .from(message)
    .where(and(eq(message.id, messageId), eq(message.matchId, p.matchId), eq(message.clubId, p.clubId), isNull(message.deletedAt)))
    .limit(1);
  if (!row) {
    res.status(404).json({ error: 'Message introuvable.' });
    return;
  }
  const byModerator = row.authorId !== me.id;
  if (byModerator && !isActiveModerator(await membershipOf(me.id, p.clubId))) {
    res.status(403).json({ error: 'Seul l’auteur ou un modérateur peut supprimer ce message.' });
    return;
  }
  await db.update(message).set({ deletedAt: new Date() }).where(eq(message.id, row.id));
  if (byModerator) {
    await logModeration({ clubId: p.clubId, actorId: me.id, action: 'content_removed', targetType: 'message', targetId: row.id, details: row.body });
  }
  emitToRoom(p.matchId, p.clubId, 'message:delete', { id: row.id });
  res.status(204).end();
});

// ---------- Fiche du stade ----------

const STADIUM_LIMITS = { name: 120, city: 80, address: 200, awayGate: 120, bannedItems: 500, notes: 1000 } as const;

// Texte facultatif : null si vide, refusé (undefined) si trop long ou mal typé.
export function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\r\n?/g, '\n').trim();
  if (text.length === 0) return null;
  return text.length <= max ? text : undefined;
}

// Le stade d'un match : celui du match, sinon le stade habituel du club qui reçoit.
export async function stadiumForMatch(matchId: string) {
  const [m] = await db
    .select({ id: match.id, stadiumId: match.stadiumId, homeClubId: match.homeClubId, awayClubId: match.awayClubId, homeStadiumId: club.stadiumId })
    .from(match)
    .innerJoin(club, eq(match.homeClubId, club.id))
    .where(eq(match.id, matchId))
    .limit(1);
  if (!m) return null;
  const stadiumId = m.stadiumId ?? m.homeStadiumId;
  const [row] = stadiumId
    ? await db
        .select({
          id: stadium.id,
          name: stadium.name,
          city: stadium.city,
          address: stadium.address,
          lat: stadium.lat,
          lng: stadium.lng,
          awayGate: stadium.awayGate,
          gatesOpenMinutes: stadium.gatesOpenMinutes,
          bannedItems: stadium.bannedItems,
          notes: stadium.notes,
          updatedAt: stadium.updatedAt,
        })
        .from(stadium)
        .where(eq(stadium.id, stadiumId))
        .limit(1)
    : [];
  return { match: m, stadium: row ?? null };
}

async function canEditStadium(userId: string | null, homeClubId: string, awayClubId: string) {
  if (!userId) return false;
  const [home, away] = await Promise.all([membershipOf(userId, homeClubId), membershipOf(userId, awayClubId)]);
  return isActiveModerator(home) || isActiveModerator(away);
}

// GET /api/matches/:matchId/stadium — lecture libre (informations pratiques, officielles).
matchesRouter.get('/:matchId/stadium', async (req, res) => {
  if (!isUuid(req.params.matchId)) {
    res.status(404).json({ error: 'Match introuvable.' });
    return;
  }
  const found = await stadiumForMatch(req.params.matchId);
  if (!found) {
    res.status(404).json({ error: 'Match introuvable.' });
    return;
  }
  const viewerId = (await optionalSession(req))?.user.id ?? null;
  const awayMembership = viewerId ? await membershipOf(viewerId, found.match.awayClubId) : null;
  res.json({
    stadium: found.stadium,
    canEdit: await canEditStadium(viewerId, found.match.homeClubId, found.match.awayClubId),
    // Infos propres à ce match, pour les visiteurs. Dans la même réponse : la copie hors-ligne les garde aussi.
    trip: await tripOf(found.match.id),
    canEditTrip: isActiveModerator(awayMembership),
    following: viewerId ? await followsTrip(viewerId, found.match.id) : false,
  });
});

// PUT /api/matches/:matchId/stadium — modérateurs vérifiés de l'un des deux clubs.
matchesRouter.put('/:matchId/stadium', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  if (!isUuid(req.params.matchId)) {
    res.status(404).json({ error: 'Match introuvable.' });
    return;
  }
  const found = await stadiumForMatch(req.params.matchId);
  if (!found) {
    res.status(404).json({ error: 'Match introuvable.' });
    return;
  }
  if (!(await canEditStadium(me.id, found.match.homeClubId, found.match.awayClubId))) {
    res.status(403).json({ error: 'Seuls les modérateurs vérifiés des deux clubs peuvent modifier cette fiche.' });
    return;
  }

  const input = (req.body ?? {}) as Record<string, unknown>;
  const name = optionalText(input.name, STADIUM_LIMITS.name);
  const fields = {
    city: optionalText(input.city, STADIUM_LIMITS.city),
    address: optionalText(input.address, STADIUM_LIMITS.address),
    awayGate: optionalText(input.awayGate, STADIUM_LIMITS.awayGate),
    bannedItems: optionalText(input.bannedItems, STADIUM_LIMITS.bannedItems),
    notes: optionalText(input.notes, STADIUM_LIMITS.notes),
  };
  const gates = input.gatesOpenMinutes;
  const gatesOpenMinutes =
    gates === undefined || gates === null || gates === '' ? null : Number.isInteger(gates) && (gates as number) >= 0 && (gates as number) <= 360 ? (gates as number) : undefined;
  if (!name || gatesOpenMinutes === undefined || Object.values(fields).some((v) => v === undefined)) {
    res.status(400).json({ error: 'Fiche invalide : nom du stade obligatoire, textes trop longs ou ouverture des portes hors limites (0 à 360 min).' });
    return;
  }

  const values = {
    name,
    city: fields.city ?? null,
    address: fields.address ?? null,
    awayGate: fields.awayGate ?? null,
    bannedItems: fields.bannedItems ?? null,
    notes: fields.notes ?? null,
    gatesOpenMinutes,
    updatedAt: new Date(),
    updatedBy: me.id,
  };

  if (found.stadium) {
    await db.update(stadium).set(values).where(eq(stadium.id, found.stadium.id));
  } else {
    const [created] = await db.insert(stadium).values(values).returning({ id: stadium.id });
    await db.update(match).set({ stadiumId: created.id }).where(eq(match.id, found.match.id));
    // Devient le stade habituel du club qui reçoit, s'il n'en avait pas.
    await db.update(club).set({ stadiumId: created.id }).where(and(eq(club.id, found.match.homeClubId), isNull(club.stadiumId)));
  }

  const modOfHome = isActiveModerator(await membershipOf(me.id, found.match.homeClubId));
  await logModeration({
    clubId: modOfHome ? found.match.homeClubId : found.match.awayClubId,
    actorId: me.id,
    action: 'stadium_updated',
    targetType: 'match',
    targetId: found.match.id,
    details: name,
  });

  const updated = await stadiumForMatch(found.match.id);
  res.json({ stadium: updated?.stadium ?? null, canEdit: true });
});

// ---------- Fiche du déplacement (infos de ce match pour les visiteurs) ----------

// PUT /api/matches/:matchId/trip { …fiche, notify } — modérateurs vérifiés du club visiteur seulement :
// un modérateur adverse ne doit pas pouvoir diriger les visiteurs. La fiche est remplacée en entier.
matchesRouter.put('/:matchId/trip', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const found = isUuid(req.params.matchId) ? await stadiumForMatch(req.params.matchId) : null;
  if (!found) {
    res.status(404).json({ error: 'Match introuvable.' });
    return;
  }
  const { id: matchId, awayClubId } = found.match;
  if (!isActiveModerator(await membershipOf(me.id, awayClubId))) {
    res.status(403).json({ error: 'Seuls les modérateurs vérifiés du club visiteur peuvent modifier cette fiche.' });
    return;
  }
  const values = parseTrip(req.body);
  if (!values) {
    res.status(400).json({ error: 'Fiche invalide : lien officiel (https) obligatoire, textes trop longs ou nombres hors limites.' });
    return;
  }
  const row = { ...values, updatedAt: new Date(), updatedBy: me.id };
  await db.insert(matchTrip).values({ matchId, ...row }).onConflictDoUpdate({ target: matchTrip.matchId, set: row });
  await logModeration({ clubId: awayClubId, actorId: me.id, action: 'trip_updated', targetType: 'match', targetId: matchId, details: `${values.awayStatus} · ${values.sourceUrl}` });
  if ((req.body as { notify?: unknown }).notify === true) {
    inBackground('Alerte fiche du déplacement', () => notifyTripUpdated({ matchId, awayClubId, updatedBy: me.id }));
  }
  res.json({ trip: await tripOf(matchId) });
});

// PUT / DELETE /api/matches/:matchId/follow — « Préviens-moi », pour les membres du club visiteur.
matchesRouter.put('/:matchId/follow', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const found = isUuid(req.params.matchId) ? await stadiumForMatch(req.params.matchId) : null;
  if (!found) {
    res.status(404).json({ error: 'Match introuvable.' });
    return;
  }
  if (!(await membershipOf(me.id, found.match.awayClubId))) {
    res.status(403).json({ error: 'Rejoins le club visiteur pour être prévenu.' });
    return;
  }
  await db.insert(matchFollow).values({ userId: me.id, matchId: found.match.id }).onConflictDoNothing();
  res.status(204).end();
});

matchesRouter.delete('/:matchId/follow', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  if (isUuid(req.params.matchId)) {
    await db.delete(matchFollow).where(and(eq(matchFollow.userId, me.id), eq(matchFollow.matchId, req.params.matchId)));
  }
  res.status(204).end();
});
