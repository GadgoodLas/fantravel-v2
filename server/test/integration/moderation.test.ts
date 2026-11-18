// Modération de base : signalements, traitement par les modérateurs, lecture seule, suppression de messages.
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db } from '../../src/db/client';
import { message, post, report } from '../../src/db/schema';
import { asUser, createUser, join, rivalry } from './fixtures';

async function setup() {
  const r = await rivalry();
  const moderator = await createUser('Modérateur');
  const reporter = await createUser('Témoin');
  await join(moderator, r.home, 'moderator');
  await join(reporter, r.home);
  const created = await asUser(r.homeFan).post(`/api/clubs/${r.home}/posts`).send({ body: 'Post limite' });
  return { ...r, moderator, reporter, postId: created.body.id as string };
}

describe('modération (intégration)', () => {
  it('un membre signale, une seule fois ; pas son propre contenu, pas un autre club', { timeout: 10_000 }, async () => {
    const { postId, reporter, homeFan, awayFan } = await setup();
    expect((await asUser(reporter).post('/api/reports').send({ type: 'post', id: postId, reason: 'Insultes' })).status).toBe(204);
    await new Promise((r) => setTimeout(r, 3_100)); // un signalement toutes les 3 s
    expect((await asUser(reporter).post('/api/reports').send({ type: 'post', id: postId })).status).toBe(204);
    expect(await db.select().from(report)).toHaveLength(1);
    expect((await asUser(homeFan).post('/api/reports').send({ type: 'post', id: postId })).status).toBe(400);
    expect((await asUser(awayFan).post('/api/reports').send({ type: 'post', id: postId })).status).toBe(403);
    expect((await asUser(null).post('/api/reports').send({ type: 'post', id: postId })).status).toBe(401);
  });

  it('le modérateur voit la file et retire le contenu ; un simple membre n’y a pas accès', async () => {
    const { home, postId, reporter, moderator } = await setup();
    await asUser(reporter).post('/api/reports').send({ type: 'post', id: postId, reason: 'Insultes' });

    expect((await asUser(reporter).get(`/api/clubs/${home}/reports`)).status).toBe(403);
    const queue = await asUser(moderator).get(`/api/clubs/${home}/reports`);
    expect(queue.status).toBe(200);
    expect(queue.body).toHaveLength(1);
    expect(queue.body[0]).toMatchObject({ type: 'post', id: postId, count: 1, reasons: ['Insultes'], body: 'Post limite' });

    expect((await asUser(moderator).post('/api/reports/resolve').send({ type: 'post', id: postId, action: 'remove' })).status).toBe(204);
    const [row] = await db.select({ deletedAt: post.deletedAt }).from(post).where(eq(post.id, postId));
    expect(row.deletedAt).not.toBeNull();
    expect((await asUser(moderator).get(`/api/clubs/${home}/reports`)).body).toHaveLength(0);
  });

  it('classer sans suite garde le contenu', async () => {
    const { home, postId, reporter, moderator } = await setup();
    await asUser(reporter).post('/api/reports').send({ type: 'post', id: postId });
    await asUser(moderator).post('/api/reports/resolve').send({ type: 'post', id: postId, action: 'dismiss' });
    const [row] = await db.select({ deletedAt: post.deletedAt }).from(post).where(eq(post.id, postId));
    expect(row.deletedAt).toBeNull();
    expect((await asUser(moderator).get(`/api/clubs/${home}/reports`)).body).toHaveLength(0);
  });

  it('lecture seule : le membre ne peut plus écrire, puis la sourdine est levée', async () => {
    const { home, homeFan, moderator, matchId } = await setup();
    const muted = await asUser(moderator).post(`/api/clubs/${home}/members/${homeFan}/mute`).send({ hours: 24 });
    expect(muted.status).toBe(200);
    expect(new Date(muted.body.mutedUntil).getTime()).toBeGreaterThan(Date.now());

    const blockedPost = await asUser(homeFan).post(`/api/clubs/${home}/posts`).send({ body: 'Encore moi' });
    expect(blockedPost.status).toBe(403);
    expect(blockedPost.body.mutedUntil).toBeTruthy();
    expect((await asUser(homeFan).post(`/api/matches/${matchId}/messages`).send({ clubId: home, body: 'Salut' })).status).toBe(403);
    // Lire reste possible.
    expect((await asUser(homeFan).get(`/api/clubs/${home}/posts`)).status).toBe(200);

    await asUser(moderator).post(`/api/clubs/${home}/members/${homeFan}/mute`).send({ hours: 0 });
    expect((await asUser(homeFan).post(`/api/matches/${matchId}/messages`).send({ clubId: home, body: 'Merci' })).status).toBe(201);
  });

  it('on ne met pas un modérateur en sourdine, et un fan ne met personne en sourdine', async () => {
    const { home, homeFan, moderator } = await setup();
    const otherModerator = await createUser('Autre modérateur');
    await join(otherModerator, home, 'moderator');
    expect((await asUser(moderator).post(`/api/clubs/${home}/members/${otherModerator}/mute`).send({ hours: 24 })).status).toBe(403);
    expect((await asUser(homeFan).post(`/api/clubs/${home}/members/${moderator}/mute`).send({ hours: 24 })).status).toBe(403);
    expect((await asUser(moderator).post(`/api/clubs/${home}/members/${homeFan}/mute`).send({ hours: 5 })).status).toBe(400);
  });

  it('messages du salon : supprimés par l’auteur ou un modérateur, pas par les autres', async () => {
    const { home, homeFan, reporter, moderator, matchId } = await setup();
    const sent = await asUser(homeFan).post(`/api/matches/${matchId}/messages`).send({ clubId: home, body: 'Message' });
    const url = `/api/matches/${matchId}/messages/${sent.body.id}?clubId=${home}`;
    expect((await asUser(reporter).delete(url)).status).toBe(403);
    expect((await asUser(moderator).delete(url)).status).toBe(204);
    const [row] = await db.select({ deletedAt: message.deletedAt }).from(message).where(eq(message.id, sent.body.id));
    expect(row.deletedAt).not.toBeNull();
    const room = await asUser(homeFan).get(`/api/matches/${matchId}/room?clubId=${home}`);
    expect(room.body.messages).toHaveLength(0);
  });
});
