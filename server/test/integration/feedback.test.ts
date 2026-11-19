// « Donner mon avis » : envoi (avec ou sans compte), email à l'équipe, lecture par l'administrateur.
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/db/client';
import { feedback, user } from '../../src/db/schema';
import { flushBackground } from '../../src/services/background';
import * as email from '../../src/services/email';
import { asUser, createUser } from './fixtures';

vi.mock('../../src/services/email', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/services/email')>();
  return { ...actual, sendEmail: vi.fn(async () => undefined) };
});

const ADMIN = 'admin@fantravel.test';

beforeEach(() => {
  process.env.ADMIN_EMAILS = ADMIN;
  vi.mocked(email.sendEmail).mockClear();
});

async function admin() {
  const id = await createUser('Admin');
  await db.update(user).set({ email: ADMIN }).where(eq(user.id, id));
  return id;
}

describe('avis des testeurs (intégration)', () => {
  it('un supporter envoie un avis : enregistré et envoyé par email à l’équipe', async () => {
    const fan = await createUser('Fan');
    const res = await asUser(fan).post('/api/feedback').send({ message: 'Le bouton J’y vais ne réagit pas', context: 'onglet : match' });
    expect(res.status).toBe(201);
    await flushBackground();
    const [row] = await db.select().from(feedback);
    expect(row).toMatchObject({ userId: fan, message: 'Le bouton J’y vais ne réagit pas', context: 'onglet : match' });
    expect(email.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: ADMIN, subject: expect.stringContaining('Le bouton') }));
  });

  it('sans compte aussi, mais pas de message vide ni d’envois en rafale', async () => {
    expect((await asUser(null).post('/api/feedback').send({ message: 'ok' })).status).toBe(400);
    expect((await asUser(null).post('/api/feedback').send({ message: 'Super idée, bravo !' })).status).toBe(201);
    expect((await asUser(null).post('/api/feedback').send({ message: 'Et encore une autre' })).status).toBe(429);
    const [row] = await db.select().from(feedback);
    expect(row.userId).toBeNull();
  });

  it('seul l’administrateur lit les avis et les marque traités', async () => {
    const fan = await createUser('Fan');
    const boss = await admin();
    await asUser(fan).post('/api/feedback').send({ message: 'Il manque le score en direct' });

    expect((await asUser(fan).get('/api/admin/feedback')).status).toBe(403);
    const list = await asUser(boss).get('/api/admin/feedback');
    expect(list.status).toBe(200);
    expect(list.body[0]).toMatchObject({ message: 'Il manque le score en direct', handledAt: null, user: { id: fan } });

    expect((await asUser(boss).post(`/api/admin/feedback/${list.body[0].id}/handled`).send({ handled: true })).status).toBe(204);
    const [row] = await db.select().from(feedback);
    expect(row.handledAt).not.toBeNull();
  });

  it('supprimer son compte supprime ses avis', async () => {
    const fan = await createUser('Fan');
    await asUser(fan).post('/api/feedback').send({ message: 'Avis avant de partir' });
    await asUser(fan).delete('/api/me').send({ confirm: 'SUPPRIMER' });
    expect(await db.select().from(feedback)).toHaveLength(0);
  });
});
