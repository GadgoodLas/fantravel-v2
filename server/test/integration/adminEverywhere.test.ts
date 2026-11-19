// L'administrateur est modérateur de tous les clubs, sans y être inscrit.
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/client';
import { clubMember, match, post, user } from '../../src/db/schema';
import { resetAdminCache } from '../../src/services/admin';
import { asUser, createUser, rivalry } from './fixtures';

const ADMIN = 'patron@fantravel.test';

beforeEach(() => {
  process.env.ADMIN_EMAILS = ADMIN;
  resetAdminCache();
});

async function admin() {
  const id = await createUser('Patron');
  await db.update(user).set({ email: ADMIN }).where(eq(user.id, id));
  return id;
}

describe('administrateur = modérateur partout (intégration)', () => {
  it('modère un club dont il n’est pas membre, sans compter parmi ses supporters', async () => {
    const { home, away, homeFan, awayFan, matchId } = await rivalry();
    const boss = await admin();

    // Rendez-vous dans les deux clubs.
    const [m] = await db.select({ kickoffAt: match.kickoffAt }).from(match).where(eq(match.id, matchId));
    const meetAt = new Date(m.kickoffAt.getTime() - 2 * 3_600_000).toISOString();
    expect((await asUser(boss).post(`/api/matches/${matchId}/meetups`).send({ clubId: home, placeName: 'Bar', meetAt })).status).toBe(201);
    expect((await asUser(boss).post(`/api/matches/${matchId}/meetups`).send({ clubId: away, placeName: 'Gare', meetAt })).status).toBe(201);

    // Suppression d'un post d'un supporter.
    const created = await asUser(homeFan).post(`/api/clubs/${home}/posts`).send({ body: 'Post à retirer' });
    expect((await asUser(boss).delete(`/api/posts/${created.body.id}`)).status).toBe(204);
    const [p] = await db.select({ deletedAt: post.deletedAt }).from(post).where(eq(post.id, created.body.id));
    expect(p.deletedAt).not.toBeNull();

    // Lecture seule d'un supporter adverse ; lui-même ne peut pas être mis en lecture seule.
    expect((await asUser(boss).post(`/api/clubs/${away}/members/${awayFan}/mute`).send({ hours: 24 })).status).toBe(200);
    expect(await db.select().from(clubMember).where(eq(clubMember.userId, boss))).toHaveLength(0);
    expect((await asUser(null).get(`/api/clubs/${home}`)).body.memberCount).toBe(1);

    const state = await asUser(boss).get(`/api/clubs/${home}/verification`);
    expect(state.body).toMatchObject({ status: 'approved', admin: true });
  });

  it('voit les signalements de tous les clubs ; un simple supporter non', async () => {
    const { home, away, homeFan, awayFan } = await rivalry();
    const boss = await admin();
    const witnessHome = await createUser('Témoin domicile');
    const witnessAway = await createUser('Témoin extérieur');
    await db.insert(clubMember).values([
      { userId: witnessHome, clubId: home },
      { userId: witnessAway, clubId: away },
    ]);
    const a = await asUser(homeFan).post(`/api/clubs/${home}/posts`).send({ body: 'Signalé à domicile' });
    const b = await asUser(awayFan).post(`/api/clubs/${away}/posts`).send({ body: 'Signalé à l’extérieur' });
    await asUser(witnessHome).post('/api/reports').send({ type: 'post', id: a.body.id });
    await asUser(witnessAway).post('/api/reports').send({ type: 'post', id: b.body.id });

    expect((await asUser(homeFan).get('/api/admin/reports')).status).toBe(403);
    const all = await asUser(boss).get('/api/admin/reports');
    expect(all.status).toBe(200);
    expect(all.body.map((r: { clubId: string }) => r.clubId).sort()).toEqual([home, away].sort());
    expect(all.body.find((r: { clubId: string }) => r.clubId === home).clubName).toBeTruthy();

    expect((await asUser(boss).post('/api/reports/resolve').send({ type: 'post', id: b.body.id, action: 'remove' })).status).toBe(204);
    expect((await asUser(boss).get('/api/admin/reports')).body).toHaveLength(1);
  });

  it('« J’y vais » de l’administrateur : enregistré pour ce club, relu après rechargement, visible des autres', async () => {
    const { home, away, homeFan, matchId } = await rivalry();
    const boss = await admin();
    expect((await asUser(boss).put(`/api/matches/${matchId}/attendance`).send({ clubId: home, status: 'going' })).status).toBe(200);

    const mine = await asUser(boss).get(`/api/matches/${matchId}/room?clubId=${home}`);
    expect(mine.body.viewer.attendance).toBe('going');
    expect(mine.body.goingCount).toBe(1);
    const theirs = await asUser(homeFan).get(`/api/matches/${matchId}/room?clubId=${home}`);
    expect(theirs.body.attendees.map((a: { user: { id: string } }) => a.user.id)).toContain(boss);
    // Pas compté côté adverse.
    expect((await asUser(boss).get(`/api/matches/${matchId}/room?clubId=${away}`)).body.goingCount).toBe(0);
  });
});
