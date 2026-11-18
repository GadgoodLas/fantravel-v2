// Fil du club, sur une vraie base : qui peut lire, poster, réagir, commenter, supprimer.
import { describe, expect, it } from 'vitest';
import { asUser, createUser, join, rivalry } from './fixtures';

describe('fil du club (intégration)', () => {
  it('un membre publie ; tout le monde peut lire, même sans compte', async () => {
    const { home, homeFan, awayFan } = await rivalry();

    const created = await asUser(homeFan).post(`/api/clubs/${home}/posts`).send({ body: 'Allez !' });
    expect(created.status).toBe(201);

    const anonymous = await asUser(null).get(`/api/clubs/${home}/posts`);
    expect(anonymous.status).toBe(200);
    expect(anonymous.body.posts.map((p: { body: string }) => p.body)).toEqual(['Allez !']);
    expect(anonymous.body.viewer).toEqual({ signedIn: false, isMember: false });

    const rival = await asUser(awayFan).get(`/api/clubs/${home}/posts`);
    expect(rival.body.viewer).toEqual({ signedIn: true, isMember: false });
  });

  it('un supporter adverse ne peut ni poster, ni réagir, ni commenter', async () => {
    const { home, homeFan, awayFan } = await rivalry();
    const post = await asUser(homeFan).post(`/api/clubs/${home}/posts`).send({ body: 'Chez nous' });

    expect((await asUser(awayFan).post(`/api/clubs/${home}/posts`).send({ body: 'Intrus' })).status).toBe(403);
    expect((await asUser(awayFan).put(`/api/posts/${post.body.id}/reaction`)).status).toBe(403);
    expect((await asUser(awayFan).post(`/api/posts/${post.body.id}/comments`).send({ body: 'Intrus' })).status).toBe(403);

    const feed = await asUser(homeFan).get(`/api/clubs/${home}/posts`);
    expect(feed.body.posts).toHaveLength(1);
    expect(feed.body.posts[0]).toMatchObject({ reactionCount: 0, commentCount: 0 });
  });

  it('réaction ⚽ et commentaires d’un membre sont comptés', async () => {
    const { home, homeFan } = await rivalry();
    const friend = await createUser('Ami');
    await join(friend, home);
    const post = await asUser(homeFan).post(`/api/clubs/${home}/posts`).send({ body: 'Qui vient ?' });

    expect((await asUser(friend).put(`/api/posts/${post.body.id}/reaction`)).status).toBe(204);
    expect((await asUser(friend).put(`/api/posts/${post.body.id}/reaction`)).status).toBe(204); // pas de double réaction
    expect((await asUser(friend).post(`/api/posts/${post.body.id}/comments`).send({ body: 'Moi !' })).status).toBe(201);

    const feed = await asUser(friend).get(`/api/clubs/${home}/posts`);
    expect(feed.body.posts[0]).toMatchObject({ reactionCount: 1, commentCount: 1, reactedByMe: true, canDelete: false });

    expect((await asUser(friend).delete(`/api/posts/${post.body.id}/reaction`)).status).toBe(204);
    const after = await asUser(friend).get(`/api/clubs/${home}/posts`);
    expect(after.body.posts[0]).toMatchObject({ reactionCount: 0, reactedByMe: false });
  });

  it('supprimer : l’auteur ou un modérateur vérifié, pas un autre membre ni un modérateur expiré', async () => {
    const { home, homeFan } = await rivalry();
    const other = await createUser('Autre membre');
    const expired = await createUser('Modérateur expiré');
    const moderator = await createUser('Modérateur');
    await join(other, home);
    await join(expired, home, 'expired-moderator');
    await join(moderator, home, 'moderator');

    const first = await asUser(homeFan).post(`/api/clubs/${home}/posts`).send({ body: 'Post 1' });
    expect((await asUser(other).delete(`/api/posts/${first.body.id}`)).status).toBe(403);
    expect((await asUser(expired).delete(`/api/posts/${first.body.id}`)).status).toBe(403);
    expect((await asUser(moderator).delete(`/api/posts/${first.body.id}`)).status).toBe(204);

    const feed = await asUser(homeFan).get(`/api/clubs/${home}/posts`);
    expect(feed.body.posts).toHaveLength(0);
  });

  it('anti-flood : deux posts coup sur coup sont refusés', async () => {
    const { home, homeFan } = await rivalry();
    expect((await asUser(homeFan).post(`/api/clubs/${home}/posts`).send({ body: 'Un' })).status).toBe(201);
    expect((await asUser(homeFan).post(`/api/clubs/${home}/posts`).send({ body: 'Deux' })).status).toBe(429);
  });

  it('une photo doit appartenir à l’auteur et au club', async () => {
    const { home, homeFan } = await rivalry();
    const res = await asUser(homeFan)
      .post(`/api/clubs/${home}/posts`)
      .send({ body: '', imagePath: `${home}/u_autre/11111111-1111-1111-1111-111111111111.webp` });
    expect(res.status).toBe(400);
  });
});
