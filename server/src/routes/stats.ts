// Audience anonyme (POST /api/v) et statistiques pour l'administrateur (GET /api/admin/stats).
import { Router } from 'express';
import { and, count, countDistinct, desc, eq, gte, isNotNull, isNull, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { attendance, club, clubMember, feedback, guestAttendance, meetup, message, post, postComment, session, user, visitDaily, visitSource } from '../db/schema';
import { optionalSession } from '../middleware/requireAuth';
import { cleanSource, recordArrival, recordMatchView, recordVisit } from '../services/audience';
import { activeGuest } from '../services/guests';
import { inBackground } from '../services/background';

export const visitRouter = Router();

// POST /api/v — une page vue de l'app. Aucune donnée n'est renvoyée ni stockée chez le visiteur.
visitRouter.post('/', async (req, res) => {
  res.status(204).end();
  const ip = String(req.headers['cf-connecting-ip'] ?? req.ip ?? '');
  const userAgent = String(req.headers['user-agent'] ?? '').slice(0, 300);
  const source = cleanSource((req.body ?? {}).src);
  inBackground('Mesure d’audience', async () => {
    const signedIn = Boolean(await optionalSession(req));
    await recordVisit({ ip, userAgent, signedIn });
    if (source) await recordArrival(source, userAgent);
  });
});

// POST /api/v/match { src } — le match s'est affiché (visite venue d'un lien suivi).
visitRouter.post('/match', (req, res) => {
  res.status(204).end();
  const userAgent = String(req.headers['user-agent'] ?? '').slice(0, 300);
  const source = cleanSource((req.body ?? {}).src);
  if (source) inBackground('Mesure d’audience', () => recordMatchView(source, userAgent));
});

const DAY = 86_400_000;
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

// Les 30 derniers jours, du plus ancien au plus récent, jours vides compris.
function last30Days(now: Date): string[] {
  return Array.from({ length: 30 }, (_, i) => dayOf(new Date(now.getTime() - (29 - i) * DAY)));
}

export const adminStatsRouter = Router();

adminStatsRouter.get('/', async (_req, res) => {
  const now = new Date();
  const days = last30Days(now);
  const since30 = new Date(now.getTime() - 30 * DAY);
  const since7 = new Date(now.getTime() - 7 * DAY);

  const one = async <T extends { value: number }>(q: Promise<T[]>) => Number((await q)[0]?.value ?? 0);

  const [users, members, followedClubs, posts, comments, messages, accountAttendances, guestAttendances, meetups, feedbacks, active7, active30] = await Promise.all([
    one(db.select({ value: count() }).from(user)),
    one(db.select({ value: count() }).from(clubMember)),
    one(db.select({ value: countDistinct(clubMember.clubId) }).from(clubMember)),
    one(db.select({ value: count() }).from(post).where(isNull(post.deletedAt))),
    one(db.select({ value: count() }).from(postComment).where(isNull(postComment.deletedAt))),
    one(db.select({ value: count() }).from(message).where(isNull(message.deletedAt))),
    one(db.select({ value: count() }).from(attendance)),
    one(db.select({ value: count() }).from(guestAttendance).where(activeGuest())),
    one(db.select({ value: count() }).from(meetup)),
    one(db.select({ value: count() }).from(feedback)),
    // Actif = session utilisée sur la période (prolongée au plus une fois par jour).
    one(db.select({ value: countDistinct(session.userId) }).from(session).where(gte(session.updatedAt, since7))),
    one(db.select({ value: countDistinct(session.userId) }).from(session).where(gte(session.updatedAt, since30))),
  ]);

  const signups = await db
    .select({ day: sql<string>`to_char(${user.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`, value: count() })
    .from(user)
    .where(gte(user.createdAt, new Date(now.getTime() - 30 * DAY)))
    .groupBy(sql`1`);
  const posted = await db
    .select({ day: sql<string>`to_char(${post.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`, value: count() })
    .from(post)
    .where(gte(post.createdAt, since30))
    .groupBy(sql`1`);
  const visits = await db.select().from(visitDaily).where(gte(visitDaily.day, days[0]));

  const topClubs = await db
    .select({ id: club.id, name: club.name, logoUrl: club.logoUrl, members: count() })
    .from(clubMember)
    .innerJoin(club, eq(clubMember.clubId, club.id))
    .groupBy(club.id, club.name, club.logoUrl)
    .orderBy(desc(count()))
    .limit(10);

  const sources = await db
    .select({ source: visitSource.source, arrivals: sql<number>`sum(${visitSource.arrivals})::int`, matchViews: sql<number>`sum(${visitSource.matchViews})::int` })
    .from(visitSource)
    .where(gte(visitSource.day, days[0]))
    .groupBy(visitSource.source)
    .orderBy(desc(sql`2`))
    .limit(20);

  // Par source : comptes créés (30 jours) et parmi eux, ceux qui ont dit « J'y vais » au moins une fois.
  const since = new Date(`${days[0]}T00:00:00Z`);
  const recruits = await db
    .select({
      source: user.source,
      accounts: sql<number>`count(distinct ${user.id})::int`,
      going: sql<number>`count(distinct ${attendance.userId})::int`,
    })
    .from(user)
    .leftJoin(attendance, eq(attendance.userId, user.id))
    .where(and(isNotNull(user.source), gte(user.createdAt, since)))
    .groupBy(user.source);
  // Invités : tous ceux qui ont dit « J'y vais » sans compte, dont ceux passés ensuite sur un compte (converted).
  const guests = await db
    .select({ source: guestAttendance.source, value: count(), converted: count(guestAttendance.claimedAt) })
    .from(guestAttendance)
    .where(and(isNotNull(guestAttendance.source), isNull(guestAttendance.removedAt), gte(guestAttendance.createdAt, since)))
    .groupBy(guestAttendance.source);
  const guestsBySource = new Map(guests.map((g) => [g.source as string, g]));
  const recruitsBySource = new Map(recruits.map((r) => [r.source as string, r]));
  const sourceNames = [...new Set([...sources.map((s) => s.source), ...recruits.map((r) => r.source as string), ...guestsBySource.keys()])];

  const byDay = <T extends { day: string }>(rows: T[]) => new Map(rows.map((r) => [r.day, r]));
  const s = byDay(signups);
  const p = byDay(posted);
  const v = byDay(visits);

  res.json({
    totals: { users, members, followedClubs, posts, comments, messages, attendances: accountAttendances + guestAttendances, meetups, feedbacks, active7, active30 },
    daily: days.map((day) => ({
      day,
      visitors: v.get(day)?.visitors ?? 0,
      signedInVisitors: v.get(day)?.signedInVisitors ?? 0,
      pageviews: v.get(day)?.pageviews ?? 0,
      signups: Number(s.get(day)?.value ?? 0),
      posts: Number(p.get(day)?.value ?? 0),
    })),
    topClubs: topClubs.map((c) => ({ ...c, members: Number(c.members) })),
    sources: sourceNames
      .map((name) => ({
        source: name,
        arrivals: Number(sources.find((s) => s.source === name)?.arrivals ?? 0),
        matchViews: Number(sources.find((s) => s.source === name)?.matchViews ?? 0),
        guests: Number(guestsBySource.get(name)?.value ?? 0),
        converted: Number(guestsBySource.get(name)?.converted ?? 0),
        accounts: Number(recruitsBySource.get(name)?.accounts ?? 0),
        going: Number(recruitsBySource.get(name)?.going ?? 0),
      }))
      .sort((a, b) => b.accounts - a.accounts || b.arrivals - a.arrivals),
  });
});

