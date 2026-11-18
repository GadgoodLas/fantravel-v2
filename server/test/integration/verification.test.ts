// Vérification des modérateurs : justificatif → décision de l'administrateur → modérateur jusqu'au 31 juillet.
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/db/client';
import { clubMember, user, verificationRequest } from '../../src/db/schema';
import { flushBackground } from '../../src/services/background';
import * as storage from '../../src/services/storage';
import { asUser, createUser, rivalry } from './fixtures';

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

function sendProof(userId: string, clubId: string, bytes: Buffer = JPEG) {
  return asUser(userId).post(`/api/clubs/${clubId}/verification`).set('Content-Type', 'image/jpeg').send(bytes);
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
    expect((await asUser(admin).get('/api/me')).body.isAdmin).toBe(true);

    const decided = await asUser(admin).post(`/api/admin/verifications/${list.body[0].id}`).send({ approve: true });
    expect(decided.status).toBe(200);
    await flushBackground();

    const [m] = await db.select().from(clubMember).where(eq(clubMember.userId, homeFan));
    expect(m.role).toBe('moderator');
    expect(m.verifiedUntil!.getUTCMonth()).toBe(6); // 31 juillet
    const [r] = await db.select().from(verificationRequest);
    expect(r.proofUrl).toBeNull();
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
});
