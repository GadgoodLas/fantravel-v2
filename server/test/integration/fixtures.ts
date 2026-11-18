// Données de départ des tests d'intégration et requêtes « en tant que » un utilisateur.
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../../src/app';
import { db } from '../../src/db/client';
import { club, clubMember, competition, match, user } from '../../src/db/schema';
import { TEST_USER_HEADER } from './session';

export const app = createApp();

let counter = 0;
const nextNumber = () => 1_000_000 + ++counter + Math.floor(Math.random() * 1_000_000);

export async function createUser(name = 'Supporter') {
  const id = `u_${randomUUID().replaceAll('-', '')}`;
  await db.insert(user).values({ id, name, email: `${id}@test.local`, emailVerified: true });
  return id;
}

export async function createClub(name: string) {
  const [row] = await db.insert(club).values({ externalId: nextNumber(), name }).returning({ id: club.id });
  return row.id;
}

export async function createMatch(homeClubId: string, awayClubId: string, kickoffAt = new Date(Date.now() + 7 * 24 * 3_600_000)) {
  const [comp] = await db
    .insert(competition)
    .values({ externalId: nextNumber(), name: 'Coupe test', region: 'europe', season: 2026 })
    .returning({ id: competition.id });
  const [row] = await db
    .insert(match)
    .values({ externalId: nextNumber(), competitionId: comp.id, homeClubId, awayClubId, kickoffAt, status: 'Not started' })
    .returning({ id: match.id });
  return row.id;
}

// Adhésion à un club ; `moderator` = modérateur vérifié (ou à la vérification expirée).
export async function join(userId: string, clubId: string, role: 'fan' | 'moderator' | 'expired-moderator' = 'fan') {
  const verifiedUntil =
    role === 'moderator' ? new Date(Date.now() + 30 * 24 * 3_600_000) : role === 'expired-moderator' ? new Date(Date.now() - 24 * 3_600_000) : null;
  await db.insert(clubMember).values({
    userId,
    clubId,
    role: role === 'fan' ? 'fan' : 'moderator',
    verifiedUntil,
    verificationMethod: role === 'fan' ? null : 'proof',
  });
}

// Requêtes HTTP en tant que `userId` (ou anonyme si null).
export function asUser(userId: string | null) {
  const withUser = <T extends { set: (k: string, v: string) => T }>(req: T) => (userId ? req.set(TEST_USER_HEADER, userId) : req);
  return {
    get: (url: string) => withUser(request(app).get(url)),
    post: (url: string) => withUser(request(app).post(url)),
    put: (url: string) => withUser(request(app).put(url)),
    patch: (url: string) => withUser(request(app).patch(url)),
    delete: (url: string) => withUser(request(app).delete(url)),
  };
}

// Deux clubs qui s'affrontent, avec un supporter de chaque côté.
export async function rivalry() {
  const home = await createClub('Club Domicile');
  const away = await createClub('Club Extérieur');
  const homeFan = await createUser('Fan Domicile');
  const awayFan = await createUser('Fan Extérieur');
  await join(homeFan, home);
  await join(awayFan, away);
  const matchId = await createMatch(home, away);
  return { home, away, homeFan, awayFan, matchId };
}
