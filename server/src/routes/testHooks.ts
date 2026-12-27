// Routes réservées aux tests de bout en bout (Playwright). Montées seulement si E2E_TEST_HOOKS=1
// et JAMAIS en production (vérifié deux fois : ici et dans app.ts).
import { Router } from 'express';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { club, clubMember, competition, match, user } from '../db/schema';
import { endOfSeason } from '../services/season';
import { resetGuestLimits } from '../services/guests';

export function testHooksEnabled(): boolean {
  return process.env.E2E_TEST_HOOKS === '1' && process.env.NODE_ENV !== 'production';
}

// Derniers liens de connexion « envoyés », par adresse (aucun email ne part vraiment).
export const testOutbox = new Map<string, string>();

const TABLES = [
  'visit_source',
  'visit_unique',
  'visit_salt',
  'visit_daily',
  'feedback',
  'moderation_log',
  'api_usage',
  'report',
  'message',
  'meetup_vote',
  'meetup',
  'attendance',
  'guest_attendance',
  'match_follow',
  'match_trip',
  'post_comment',
  'post_reaction',
  'post',
  'push_subscription',
  'verification_request',
  'club_member',
  'match',
  'club',
  'stadium',
  'competition',
  'session',
  'account',
  'verification',
  'user',
];

export const testHooksRouter = Router();

testHooksRouter.use((_req, res, next) => {
  if (!testHooksEnabled()) {
    res.status(404).end();
    return;
  }
  next();
});

// POST /api/test/reset — base vide + un match entre deux clubs dans deux jours.
testHooksRouter.post('/reset', async (_req, res) => {
  await db.execute(sql.raw(`truncate table ${TABLES.map((t) => `"${t}"`).join(', ')} restart identity cascade`));
  testOutbox.clear();
  // Les « J'y vais » invités préparés par chaque test ne doivent pas atteindre la limite par adresse.
  resetGuestLimits();
  const [comp] = await db
    .insert(competition)
    .values({ externalId: 1, name: 'Coupe des tests', region: 'europe', season: 2026 })
    .returning({ id: competition.id });
  const [home] = await db.insert(club).values({ externalId: 101, name: 'Olympique Test' }).returning({ id: club.id });
  const [away] = await db.insert(club).values({ externalId: 102, name: 'Sporting Exemple' }).returning({ id: club.id });
  const kickoffAt = new Date(Date.now() + 2 * 86_400_000);
  const [m] = await db
    .insert(match)
    .values({ externalId: 1001, competitionId: comp.id, homeClubId: home.id, awayClubId: away.id, kickoffAt, status: 'Not started', round: 'Groupe A' })
    .returning({ id: match.id });
  res.json({ homeClubId: home.id, awayClubId: away.id, matchId: m.id });
});

// GET /api/test/magic-link?email= — le dernier lien de connexion demandé pour cette adresse.
testHooksRouter.get('/magic-link', (req, res) => {
  const link = testOutbox.get(String(req.query.email ?? '').toLowerCase());
  if (!link) {
    res.status(404).json({ error: 'Aucun lien pour cette adresse.' });
    return;
  }
  res.json({ link });
});

// POST /api/test/moderator { email, clubId } — nomme un modérateur vérifié (raccourci de test).
testHooksRouter.post('/moderator', async (req, res) => {
  const { email, clubId } = (req.body ?? {}) as { email?: string; clubId?: string };
  const [u] = await db.select({ id: user.id }).from(user).where(eq(user.email, String(email).toLowerCase()));
  if (!u || !clubId) {
    res.status(404).json({ error: 'Compte ou club introuvable.' });
    return;
  }
  await db
    .insert(clubMember)
    .values({ userId: u.id, clubId, role: 'moderator', verifiedUntil: endOfSeason(), verificationMethod: 'proof' })
    .onConflictDoUpdate({
      target: [clubMember.userId, clubMember.clubId],
      set: { role: 'moderator', verifiedUntil: endOfSeason(), verificationMethod: 'proof' },
    });
  res.status(204).end();
});
