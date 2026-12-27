// Avant chaque fichier de test d'intégration : connexion simulée, et base vidée avant chaque test.
import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, vi } from 'vitest';
import { db, pool } from '../../src/db/client';
import { flushBackground } from '../../src/services/background';

vi.mock('../../src/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/auth')>();
  const { testGetSession } = await import('./session');
  return { ...actual, auth: { ...actual.auth, api: { ...actual.auth.api, getSession: testGetSession } } };
});

const TABLES = [
  'visit_source',
  'visit_unique',
  'visit_salt',
  'visit_daily',
  'feedback',
  'moderation_log',
  'report',
  'api_usage',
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

beforeEach(async () => {
  if (!String(process.env.DATABASE_URL).includes('_test')) {
    throw new Error('Refus de vider une base qui ne finit pas par _test.');
  }
  // Les tâches d'arrière-plan du test précédent finissent avant le nettoyage (sinon elles écrivent dans le suivant).
  await flushBackground();
  await db.execute(sql.raw(`truncate table ${TABLES.map((t) => `"${t}"`).join(', ')} restart identity cascade`));
});

afterAll(async () => {
  await pool.end();
});
