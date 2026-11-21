// Droits RGPD : export, suppression du compte, durées de conservation.
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/db/client';
import { clubMember, meetup, message, post, postComment, report, session, user } from '../../src/db/schema';
import { runRetention } from '../../src/services/retention';
import * as storage from '../../src/services/storage';
import { asUser, createUser, join, rivalry } from './fixtures';

vi.mock('../../src/services/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/services/storage')>();
  return { ...actual, removeObjects: vi.fn(async () => undefined) };
});

beforeEach(() => vi.mocked(storage.removeObjects).mockClear());

async function withContent() {
  const r = await rivalry();
  const friend = await createUser('Ami');
  await join(friend, r.home);
  const imageUrl = storage.publicImageUrl(`${r.home}/${r.homeFan}/11111111-1111-4111-8111-111111111111.jpg`);
  const [p] = await db.insert(post).values({ clubId: r.home, authorId: r.homeFan, body: 'Mon post', imageUrl }).returning({ id: post.id });
  await db.insert(postComment).values({ postId: p.id, authorId: friend, body: 'Réponse d’un ami' });
  await db.insert(message).values({ matchId: r.matchId, clubId: r.home, authorId: r.homeFan, body: 'Allez !' });
  return { ...r, friend, postId: p.id };
}

describe('mes données (intégration)', () => {
  it('export : tout ce qui concerne le compte, rien d’autre', async () => {
    const { homeFan } = await withContent();
    const res = await asUser(homeFan).get('/api/me/export');
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/attachment/);
    expect(res.body.profile.id).toBe(homeFan);
    expect(res.body.posts.map((p: { body: string }) => p.body)).toEqual(['Mon post']);
    expect(res.body.messages).toHaveLength(1);
    expect(res.body.comments).toHaveLength(0);
    expect((await asUser(null).get('/api/me/export')).status).toBe(401);
  });

  it('suppression : il faut confirmer', async () => {
    const { homeFan } = await withContent();
    expect((await asUser(homeFan).delete('/api/me').send({})).status).toBe(400);
    expect((await asUser(homeFan).delete('/api/me').send({ confirm: 'supprimer moi' })).status).toBe(400);
    expect(await db.select().from(user).where(eq(user.id, homeFan))).toHaveLength(1);
  });

  it('suppression : compte, publications, photos, sessions et adhésions disparaissent', async () => {
    const { homeFan, friend } = await withContent();
    await db.insert(session).values({ id: 's1', token: 'tok', userId: homeFan, expiresAt: new Date(Date.now() + 3_600_000) });

    expect((await asUser(homeFan).delete('/api/me').send({ confirm: 'SUPPRIMER' })).status).toBe(204);

    expect(await db.select().from(user).where(eq(user.id, homeFan))).toHaveLength(0);
    expect(await db.select().from(post).where(eq(post.authorId, homeFan))).toHaveLength(0);
    expect(await db.select().from(message).where(eq(message.authorId, homeFan))).toHaveLength(0);
    expect(await db.select().from(session).where(eq(session.userId, homeFan))).toHaveLength(0);
    expect(await db.select().from(clubMember).where(eq(clubMember.userId, homeFan))).toHaveLength(0);
    // Les commentaires des autres sur ses posts partent avec les posts ; les autres comptes restent.
    expect(await db.select().from(postComment).where(eq(postComment.authorId, friend))).toHaveLength(0);
    expect(await db.select().from(user).where(eq(user.id, friend))).toHaveLength(1);
    expect(vi.mocked(storage.removeObjects).mock.calls.some(([bucket, paths]) => bucket === storage.BUCKET && paths.length === 1)).toBe(true);
  });

  it('suppression d’un modérateur : ses rendez-vous partent, ses décisions restent sans son nom', async () => {
    const { home, homeFan, matchId, postId } = await withContent();
    const moderator = await createUser('Modérateur');
    await join(moderator, home, 'moderator');
    await db.insert(meetup).values({ matchId, clubId: home, createdBy: moderator, placeName: 'Bar', meetAt: new Date(Date.now() + 86_400_000) });
    await db.insert(report).values({ clubId: home, targetType: 'post', targetId: postId, reporterId: homeFan, resolvedAt: new Date(), resolvedBy: moderator, resolution: 'dismissed' });

    // Le mot de confirmation d'une autre langue de l'app (ici le néerlandais) est accepté.
    expect((await asUser(moderator).delete('/api/me').send({ confirm: 'VERWIJDEREN' })).status).toBe(204);
    expect(await db.select().from(meetup)).toHaveLength(0);
    const [r] = await db.select().from(report);
    expect(r.resolvedBy).toBeNull();
  });

  it('supprimer un post efface aussi sa photo du stockage', async () => {
    const { homeFan, postId } = await withContent();
    expect((await asUser(homeFan).delete(`/api/posts/${postId}`)).status).toBe(204);
    await new Promise((r) => setTimeout(r, 20));
    const [p] = await db.select().from(post).where(eq(post.id, postId));
    expect(p.imageUrl).toBeNull();
    expect(storage.removeObjects).toHaveBeenCalledWith(storage.BUCKET, [expect.stringMatching(/\.jpg$/)]);
  });

  it('conservation : le contenu supprimé depuis plus de 90 jours est effacé', async () => {
    const { postId } = await withContent();
    const old = new Date(Date.now() - 91 * 86_400_000);
    await db.update(post).set({ deletedAt: old }).where(eq(post.id, postId));
    await db.update(message).set({ deletedAt: new Date() });
    const result = await runRetention();
    expect(result.posts).toBe(1);
    expect(result.messages).toBe(0); // supprimé aujourd'hui : encore gardé
    expect(await db.select().from(post).where(eq(post.id, postId))).toHaveLength(0);
  });
});
