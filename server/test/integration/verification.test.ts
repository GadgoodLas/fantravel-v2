// Vérification des modérateurs : justificatif → décision de l'administrateur → modérateur jusqu'au 31 juillet.
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/db/client';
import { clubMember, moderationLog, user, verificationRequest } from '../../src/db/schema';
import { flushBackground } from '../../src/services/background';
import * as storage from '../../src/services/storage';
import { asUser, createUser, join, rivalry } from './fixtures';

vi.mock('../../src/services/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/services/storage')>();
  return {
    ...actual,
    uploadImage: vi.fn(async () => undefined),
    signedUrl: vi.fn(async (_bucket: string, path: string) => `https://signed.example/${path}`),
    removeObjects: vi.fn(async () => undefined),
  };
});

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const ADMIN_EMAIL = 'admin@fantravel.test';

async function makeAdmin() {
  const admin = await createUser('Admin');
  await db.update(user).set({ email: ADMIN_EMAIL }).where(eq(user.id, admin));
  return admin;
}

beforeEach(() => {
  process.env.ADMIN_EMAILS = ADMIN_EMAIL;
  vi.mocked(storage.uploadImage).mockClear();
  vi.mocked(storage.removeObjects).mockClear();
});

async function sendProof(userId: string, clubId: string, bytes: Buffer = JPEG, opts: { name?: string; code?: string; charter?: string } = {}) {
  const code = opts.code ?? (await asUser(userId).get(`/api/clubs/${clubId}/verification`)).body.challengeCode ?? 'FT-XXXX';
  const name = opts.name ?? 'Jean Supporter';
  return asUser(userId)
    .post(`/api/clubs/${clubId}/verification?name=${encodeURIComponent(name)}&code=${encodeURIComponent(code)}&charter=${opts.charter ?? '2'}`)
    .set('Content-Type', 'image/jpeg')
    .send(bytes);
}

describe('vérification des modérateurs (intégration)', () => {
  it('le supporter envoie un justificatif, une seule demande à la fois, dans le bucket privé', async () => {
    const { home, homeFan, awayFan } = await rivalry();
    expect((await asUser(homeFan).get(`/api/clubs/${home}/verification`)).body.status).toBe('none');
    expect((await sendProof(homeFan, home)).status).toBe(201);
    expect(vi.mocked(storage.uploadImage).mock.calls[0][3]).toBe(storage.PROOF_BUCKET);
    expect((await asUser(homeFan).get(`/api/clubs/${home}/verification`)).body.status).toBe('pending');
    expect((await sendProof(homeFan, home)).status).toBe(409);
    expect((await sendProof(awayFan, home)).status).toBe(403); // pas membre de ce club
  });

  it('code du jour et nom déclaré obligatoires', async () => {
    const { home, homeFan } = await rivalry();
    const state = (await asUser(homeFan).get(`/api/clubs/${home}/verification`)).body;
    expect(state.challengeCode).toMatch(/^FT-[A-Z0-9]{4}$/);
    expect((await sendProof(homeFan, home, JPEG, { code: 'FT-AAAA' })).status).toBe(400);
    expect((await sendProof(homeFan, home, JPEG, { name: ' ' })).status).toBe(400);
    // Charte non acceptée (ou ancienne version) : refusé.
    expect((await sendProof(homeFan, home, JPEG, { charter: '1' })).status).toBe(400);
  });

  it('un fichier qui n’est pas une image est refusé', async () => {
    const { home, homeFan } = await rivalry();
    expect((await sendProof(homeFan, home, Buffer.from('<?php echo 1; ?>'))).status).toBe(415);
  });

  it('seul l’administrateur voit les demandes et décide ; validé = modérateur, justificatif supprimé', async () => {
    const { home, homeFan } = await rivalry();
    const admin = await makeAdmin();
    await sendProof(homeFan, home);

    expect((await asUser(homeFan).get('/api/admin/verifications')).status).toBe(403);
    const list = await asUser(admin).get('/api/admin/verifications');
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].proofUrl).toMatch(/^https:\/\/signed\.example\//);
    expect(list.body[0].declaredName).toBe('Jean Supporter');
    expect(list.body[0].challengeCode).toMatch(/^FT-/);
    expect((await asUser(admin).get('/api/me')).body.isAdmin).toBe(true);

    const decided = await asUser(admin).post(`/api/admin/verifications/${list.body[0].id}`).send({ approve: true });
    expect(decided.status).toBe(200);
    await flushBackground();

    const [m] = await db.select().from(clubMember).where(eq(clubMember.userId, homeFan));
    expect(m.role).toBe('moderator');
    expect(m.verifiedUntil!.getUTCMonth()).toBe(6); // 31 juillet
    const [r] = await db.select().from(verificationRequest);
    expect(r.proofUrl).toBeNull();
    expect(r.declaredName).toBeNull();
    expect(r.charterVersion).toBe(2);
    expect(r.charterAcceptedAt).not.toBeNull();
    expect(storage.removeObjects).toHaveBeenCalledTimes(1);
    expect((await asUser(homeFan).get(`/api/clubs/${home}/verification`)).body.status).toBe('approved');
    // Déjà traitée : on ne décide pas deux fois.
    expect((await asUser(admin).post(`/api/admin/verifications/${list.body[0].id}`).send({ approve: false })).status).toBe(404);
  });

  it('refusé : reste supporter, peut renvoyer un justificatif', { timeout: 20_000 }, async () => {
    const { home, homeFan } = await rivalry();
    const admin = await makeAdmin();
    await sendProof(homeFan, home);
    const [req] = await db.select().from(verificationRequest);
    await asUser(admin).post(`/api/admin/verifications/${req.id}`).send({ approve: false });
    await flushBackground();

    const [m] = await db.select().from(clubMember).where(eq(clubMember.userId, homeFan));
    expect(m.role).toBe('fan');
    expect((await asUser(homeFan).get(`/api/clubs/${home}/verification`)).body.status).toBe('rejected');
    await new Promise((r) => setTimeout(r, 10_100)); // un envoi toutes les 10 s
    expect((await sendProof(homeFan, home)).status).toBe(201);
  });

  it('l’administrateur voit les modérateurs et leur journal, et peut retirer le rôle', async () => {
    const { home, homeFan, matchId } = await rivalry();
    const admin = await makeAdmin();
    const moderator = await createUser('Modérateur');
    await join(moderator, home, 'moderator');
    const sent = await asUser(homeFan).post(`/api/matches/${matchId}/messages`).send({ clubId: home, body: 'Message limite' });
    await asUser(moderator).delete(`/api/matches/${matchId}/messages/${sent.body.id}?clubId=${home}`);
    await asUser(moderator).post(`/api/clubs/${home}/members/${homeFan}/mute`).send({ hours: 24 });

    expect((await asUser(moderator).get('/api/admin/moderators')).status).toBe(403);
    const list = await asUser(admin).get('/api/admin/moderators');
    expect(list.status).toBe(200);
    const entry = list.body.find((m: { user: { id: string } }) => m.user.id === moderator);
    expect(entry.actionCount30d).toBe(2);
    expect(entry.recentActions.map((a: { action: string }) => a.action).sort()).toEqual(['content_removed', 'member_muted']);
    expect(entry.recentActions.find((a: { action: string }) => a.action === 'content_removed').details).toBe('Message limite');

    expect((await asUser(admin).post(`/api/admin/moderators/${moderator}/${home}/revoke`)).status).toBe(204);
    const [m] = await db.select().from(clubMember).where(eq(clubMember.userId, moderator));
    expect(m.role).toBe('fan');
    const log = await db.select().from(moderationLog).where(eq(moderationLog.action, 'moderator_revoked'));
    expect(log).toHaveLength(1);
    // Un ancien modérateur ne peut plus modérer.
    expect((await asUser(moderator).get(`/api/clubs/${home}/reports`)).status).toBe(403);
  });
});

describe('entre modérateurs du club (intégration)', () => {
  async function clubWithModerators(n: number) {
    const { home, homeFan } = await rivalry();
    const mods: string[] = [];
    for (let i = 0; i < n; i++) {
      const m = await createUser(`Modérateur ${i + 1}`);
      await join(m, home, 'moderator');
      mods.push(m);
    }
    return { home, homeFan, mods };
  }

  it('3 modérateurs du club valident une demande ; un supporter ne voit rien', async () => {
    const { home, homeFan, mods } = await clubWithModerators(3);
    expect((await sendProof(homeFan, home)).status).toBe(201);
    const base = `/api/clubs/${home}/verification/peers/requests`;

    expect((await asUser(homeFan).get(base)).status).toBe(403);
    const list = await asUser(mods[0]).get(base);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ votes: 0, votedByMe: false, needed: 3, declaredName: 'Jean Supporter' });
    expect(list.body[0].proofUrl).toContain('https://signed.example/');
    const id = list.body[0].id;

    expect((await asUser(mods[0]).post(`${base}/${id}/confirm`)).body).toEqual({ status: 'pending', votes: 1 });
    // Confirmer deux fois ne compte qu'une fois.
    expect((await asUser(mods[0]).post(`${base}/${id}/confirm`)).body).toEqual({ status: 'pending', votes: 1 });
    expect((await asUser(mods[1]).post(`${base}/${id}/confirm`)).body.votes).toBe(2);
    expect((await asUser(mods[2]).post(`${base}/${id}/confirm`)).body).toEqual({ status: 'approved', votes: 3 });
    await flushBackground();

    const state = await asUser(homeFan).get(`/api/clubs/${home}/verification`);
    expect(state.body.status).toBe('approved');
    expect(storage.removeObjects).toHaveBeenCalled();
    const log = await db.select().from(moderationLog).where(eq(moderationLog.targetId, homeFan));
    expect(log[0]).toMatchObject({ action: 'moderator_approved', details: 'Validé par 3 modérateurs du club' });
  });

  it('3 signalements de modérateurs du club retirent le rôle ; on ne peut pas se signaler soi-même', async () => {
    const { home, mods } = await clubWithModerators(4);
    const [target, a, b, c] = mods;
    const flag = (from: string) => asUser(from).post(`/api/clubs/${home}/verification/peers/moderators/${target}/flag`).send({ reason: 'Abus' });

    expect((await asUser(target).post(`/api/clubs/${home}/verification/peers/moderators/${target}/flag`).send({})).status).toBe(400);
    expect((await flag(a)).body).toEqual({ revoked: false });
    expect((await flag(b)).body).toEqual({ revoked: false });
    // Un signalement retiré ne compte plus.
    await asUser(b).delete(`/api/clubs/${home}/verification/peers/moderators/${target}/flag`);
    expect((await flag(c)).body).toEqual({ revoked: false });
    const list = await asUser(a).get(`/api/clubs/${home}/verification/peers/moderators`);
    expect(list.body.find((m: { id: string }) => m.id === target)).toMatchObject({ flaggedByMe: true });

    expect((await flag(b)).body).toEqual({ revoked: true });
    const [member] = await db.select().from(clubMember).where(eq(clubMember.userId, target));
    expect(member).toMatchObject({ role: 'fan', verifiedUntil: null });
    // L'ancien modérateur n'a plus accès aux outils entre modérateurs.
    expect((await asUser(target).get(`/api/clubs/${home}/verification/peers/moderators`)).status).toBe(403);
  });
});
