// « J'y vais » sans compte, sur une vraie base.
import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/client';
import { attendance, guestAttendance, match, moderationLog, user } from '../../src/db/schema';
import { resetAdminCache } from '../../src/services/admin';
import { claimGuests, guestTokenHash, GUESTS_PER_WINDOW, resetGuestLimits } from '../../src/services/guests';
import { runRetention } from '../../src/services/retention';
import { asUser, createClub, createMatch, createUser, join, rivalry } from './fixtures';

const token = () => randomBytes(32).toString('hex');
const going = (matchId: string, clubId: string, t: string, firstName = 'Momo', extra = {}) =>
  asUser(null).put(`/api/matches/${matchId}/guest-attendance`).set('X-Guest-Token', t).send({ clubId, firstName, ...extra });
const room = (matchId: string, clubId: string, who: string | null = null, t = '') =>
  asUser(who).get(`/api/matches/${matchId}/room?clubId=${clubId}`).set('X-Guest-Token', t);

beforeEach(resetGuestLimits);

describe('présence sans compte (intégration)', () => {
  it('compté dans le total public ; se retrouve, se corrige et s’annule avec son jeton', async () => {
    const { home, away, homeFan, matchId } = await rivalry();
    await asUser(homeFan).put(`/api/matches/${matchId}/attendance`).send({ clubId: home, status: 'going' });
    const t = token();
    expect((await going(matchId, home, t)).body).toEqual({ goingCount: 2, guest: { firstName: 'Momo' } });
    expect((await going(matchId, home, t, 'Mohamed')).body).toEqual({ goingCount: 2, guest: { firstName: 'Mohamed' } });

    const mine = await room(matchId, home, null, t);
    expect(mine.body.goingCount).toBe(2);
    expect(mine.body.viewer.guest).toEqual({ firstName: 'Mohamed' });
    expect((await room(matchId, home, null, token())).body.viewer.guest).toBeNull();
    expect((await room(matchId, away)).body.goingCount).toBe(0);

    // Le jeton n'est pas en base.
    expect(JSON.stringify(await db.select().from(guestAttendance))).not.toContain(t);
    const cancel = (tk: string) => asUser(null).delete(`/api/matches/${matchId}/guest-attendance`).set('X-Guest-Token', tk).send({ clubId: home });
    expect((await cancel(token())).body.goingCount).toBe(2); // jeton d'un autre : rien ne change
    expect((await cancel(t)).body).toEqual({ goingCount: 1, guest: null });
    expect(await db.select().from(guestAttendance)).toHaveLength(0);
  });

  it('un invité ne voit ni salon, ni présents, ni rendez-vous ; les membres voient son prénom', async () => {
    const { home, homeFan, awayFan, matchId } = await rivalry();
    await asUser(homeFan).post(`/api/matches/${matchId}/messages`).send({ clubId: home, body: 'Secret' });
    const t = token();
    const put = await going(matchId, home, t);
    expect(Object.keys(put.body).sort()).toEqual(['goingCount', 'guest']);
    expect((await room(matchId, home, null, t)).body).toMatchObject({ attendees: [], guests: [], meetups: [], messages: [] });
    expect((await room(matchId, home, awayFan)).body.guests).toEqual([]);
    const member = (await room(matchId, home, homeFan)).body;
    expect(member.guests.map((g: { firstName: string }) => g.firstName)).toEqual(['Momo']);
    expect(JSON.stringify(member)).not.toContain('tokenHash');
    expect((await asUser(null).get(`/api/matches/${matchId}/meetups?clubId=${home}`).set('X-Guest-Token', t)).status).toBe(401);
  });

  it('refus : prénom ou jeton invalide, club hors match, match fini, déjà connecté, jeton d’un autre match', async () => {
    const { home, away, homeFan, matchId } = await rivalry();
    expect((await going(matchId, home, token(), 'site.com')).status).toBe(422);
    expect((await going(matchId, home, 'court')).status).toBe(400);
    expect((await going(matchId, await createClub('Hors match'), token())).status).toBe(404);
    const past = await createMatch(home, away, new Date(Date.now() - 4 * 3_600_000));
    expect((await going(past, home, token())).status).toBe(409);
    const signedIn = await asUser(homeFan).put(`/api/matches/${matchId}/guest-attendance`).set('X-Guest-Token', token()).send({ clubId: home, firstName: 'Momo' });
    expect(signedIn.status).toBe(409);
    const t = token();
    await going(matchId, home, t);
    expect((await going(await createMatch(home, away), home, t)).status).toBe(403);
  });

  it('trop de demandes depuis la même adresse : 429', async () => {
    const { home, matchId } = await rivalry();
    for (let i = 0; i < GUESTS_PER_WINDOW; i++) expect((await going(matchId, home, token())).status).toBe(200);
    expect((await going(matchId, home, token())).status).toBe(429);
  });

  it('l’invité qui répond ensuite avec son compte n’est compté qu’une fois', async () => {
    const { home, homeFan, matchId } = await rivalry();
    const t = token();
    await going(matchId, home, t);
    const res = await asUser(homeFan).put(`/api/matches/${matchId}/attendance`).set('X-Guest-Token', t).send({ clubId: home, status: 'going' });
    expect(res.body).toMatchObject({ goingCount: 1, guests: [] });
  });

  it('un modérateur retire un invité : masqué, journalisé sans le prénom, et l’appareil ne se réinscrit pas', async () => {
    const { home, away, homeFan, matchId } = await rivalry();
    const mod = await createUser('Modératrice');
    await join(mod, home, 'moderator');
    const rivalMod = await createUser('Modérateur adverse');
    await join(rivalMod, away, 'moderator');
    const t = token();
    await going(matchId, home, t, 'Vilain');
    const [g] = await db.select().from(guestAttendance);
    const url = `/api/matches/${matchId}/guests/${g.id}?clubId=`;
    expect((await asUser(null).delete(url + home)).status).toBe(401);
    expect((await asUser(homeFan).delete(url + home)).status).toBe(403);
    expect((await asUser(rivalMod).delete(url + home)).status).toBe(403);
    expect((await asUser(rivalMod).delete(url + away)).status).toBe(404);
    expect((await asUser(mod).delete(url + home)).body).toMatchObject({ goingCount: 0, guests: [] });
    expect((await going(matchId, home, t)).status).toBe(403);
    // Annuler n'efface pas la trace du retrait.
    await asUser(null).delete(`/api/matches/${matchId}/guest-attendance`).set('X-Guest-Token', t).send({ clubId: home });
    expect((await going(matchId, home, t)).status).toBe(403);
    expect((await room(matchId, home, null, t)).body).toMatchObject({ goingCount: 0, viewer: { guest: null } });
    const logs = await db.select().from(moderationLog).where(eq(moderationLog.action, 'guest_removed'));
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs)).not.toContain('Vilain');
  });

  it('effacé 30 jours après le match, pas avant', async () => {
    const { home, matchId } = await rivalry();
    await going(matchId, home, token());
    const [m] = await db.select().from(match).where(eq(match.id, matchId));
    const at = (days: number) => new Date(m.kickoffAt.getTime() + days * 86_400_000);
    expect((await runRetention(at(29))).guests).toBe(0);
    expect((await runRetention(at(31))).guests).toBe(1);
  });

  it('stats : invités par source', async () => {
    const { home, matchId } = await rivalry();
    process.env.ADMIN_EMAILS = 'stats@fantravel.test';
    const boss = await createUser('Stats');
    await db.update(user).set({ email: 'stats@fantravel.test' }).where(eq(user.id, boss));
    resetAdminCache();
    await going(matchId, home, token(), 'Momo', { source: 'ca-boost2' });
    const res = await asUser(boss).get('/api/admin/stats');
    expect(res.body.sources).toContainEqual({ source: 'ca-boost2', arrivals: 0, matchViews: 0, guests: 1, converted: 0, accounts: 0, going: 0 });
    expect(res.body.totals.attendances).toBe(1);
  });
});

describe('de l’invité au compte (intégration)', () => {
  const claim = (who: string | null, body: object) => asUser(who).post('/api/me/claim-guest').send(body);
  const prepare = (tokens: string[], code: string) => asUser(null).post('/api/guest-claims').send({ tokens, code });

  it('même appareil : la présence passe sur le compte, le total ne change pas, une seule fois', async () => {
    const { home, homeFan, matchId } = await rivalry();
    const t = token();
    await going(matchId, home, t, 'Momo', { source: 'ca' });
    await going(matchId, home, token(), 'Autre');
    expect((await claim(null, { tokens: [t] })).status).toBe(401);
    expect((await claim(homeFan, { tokens: [t] })).body).toEqual({ claimed: [matchId], pending: [] });
    const r = (await room(matchId, home, homeFan)).body;
    expect(r).toMatchObject({ goingCount: 2, viewer: { attendance: 'going' } });
    expect(r.guests.map((g: { firstName: string }) => g.firstName)).toEqual(['Autre']);
    expect((await claim(homeFan, { tokens: [t] })).body).toEqual({ claimed: [], pending: [] });
    // Prénom effacé, source gardée pour les stats.
    const rows = await db.select().from(guestAttendance).where(eq(guestAttendance.tokenHash, guestTokenHash(t)!));
    expect(rows[0]).toMatchObject({ firstName: '', source: 'ca', claimCodeHash: null });
  });

  it('autre navigateur : le code du lien suffit, une seule fois ; l’appareil d’origine ne recompte pas', async () => {
    const { home, homeFan, matchId } = await rivalry();
    const other = await createUser('Autre');
    await join(other, home);
    const t = token();
    const code = token();
    await going(matchId, home, t);
    expect((await prepare([t], code)).status).toBe(204);
    expect(JSON.stringify(await db.select().from(guestAttendance))).not.toContain(code);
    expect((await claim(homeFan, { code: token() })).body.claimed).toEqual([]);
    expect((await claim(homeFan, { code })).body.claimed).toEqual([matchId]);
    expect((await claim(other, { code })).body.claimed).toEqual([]);
    expect((await room(matchId, home, null, t)).body).toMatchObject({ goingCount: 1, viewer: { guest: null, guestClaimed: true } });
    expect((await going(matchId, home, t)).status).toBe(410);
    expect((await room(matchId, home)).body.goingCount).toBe(1);
  });

  it('code expiré, jeton inconnu ou demande mal formée : rien ne bouge', async () => {
    const { home, homeFan, matchId } = await rivalry();
    const t = token();
    const code = token();
    await going(matchId, home, t);
    await prepare([token()], code); // ne possède pas le jeton
    expect((await claim(homeFan, { code })).body.claimed).toEqual([]);
    await prepare([t], code);
    const later = new Date(Date.now() + 31 * 60_000);
    expect((await claimGuests(homeFan, [], guestTokenHash(code), later)).claimed).toEqual([]);
    expect((await prepare('x' as unknown as string[], 'y')).status).toBe(204);
    expect((await claim(homeFan, { tokens: 'x', code: 12 })).body).toEqual({ claimed: [], pending: [] });
    expect((await claim(homeFan, {})).body).toEqual({ claimed: [], pending: [] });
    expect((await room(matchId, home)).body.goingCount).toBe(1);
  });

  it('compte d’un autre club : la présence reste en attente, jamais déplacée vers l’adversaire', async () => {
    const { home, awayFan, matchId } = await rivalry();
    const t = token();
    await going(matchId, home, t);
    expect((await claim(awayFan, { tokens: [t] })).body).toEqual({ claimed: [], pending: [matchId] });
    expect((await room(matchId, home)).body.goingCount).toBe(1);
    expect(await db.select().from(attendance)).toHaveLength(0);
  });

  it('déjà présent avec le compte (« au stade ») : pas de doublon, le statut reste', async () => {
    const { home, homeFan } = await rivalry();
    const today = await createMatch(home, await createClub('Adversaire'), new Date(Date.now() + 2 * 3_600_000));
    const t = token();
    await going(today, home, t);
    await asUser(homeFan).put(`/api/matches/${today}/attendance`).send({ clubId: home, status: 'at_stadium' });
    await claim(homeFan, { tokens: [t] });
    expect((await room(today, home, homeFan)).body).toMatchObject({ goingCount: 1, viewer: { attendance: 'at_stadium' } });
  });

  it('retiré par un modérateur : ne revient pas par le compte', async () => {
    const { home, homeFan, matchId } = await rivalry();
    const t = token();
    await going(matchId, home, t);
    await db.update(guestAttendance).set({ removedAt: new Date() });
    expect((await claim(homeFan, { tokens: [t] })).body).toEqual({ claimed: [], pending: [] });
    expect(await db.select().from(attendance)).toHaveLength(0);
  });

  it('deux comptes en même temps : un seul l’obtient', async () => {
    const { home, homeFan, matchId } = await rivalry();
    const other = await createUser('Autre');
    await join(other, home);
    const t = token();
    await going(matchId, home, t);
    const results = await Promise.all([claim(homeFan, { tokens: [t] }), claim(other, { tokens: [t] })]);
    expect(results.flatMap((r) => r.body.claimed)).toEqual([matchId]);
    expect(await db.select().from(attendance)).toHaveLength(1);
  });

  it('stats : invités et, parmi eux, ceux devenus comptes', async () => {
    const { home, homeFan, matchId } = await rivalry();
    process.env.ADMIN_EMAILS = 'stats@fantravel.test';
    const boss = await createUser('Stats');
    await db.update(user).set({ email: 'stats@fantravel.test' }).where(eq(user.id, boss));
    resetAdminCache();
    const t = token();
    await going(matchId, home, t, 'Momo', { source: 'ca' });
    await going(matchId, home, token(), 'Autre', { source: 'ca' });
    await claim(homeFan, { tokens: [t] });
    const body = (await asUser(boss).get('/api/admin/stats')).body;
    expect(body.sources).toContainEqual(expect.objectContaining({ source: 'ca', guests: 2, converted: 1 }));
    expect(body.totals.attendances).toBe(2);
  });
});
