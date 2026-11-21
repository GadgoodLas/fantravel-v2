// Profil et adhésion au club, sur une vraie base.
import { describe, expect, it } from 'vitest';
import { asUser, createClub, createUser, join } from './fixtures';

describe('profil et club (intégration)', () => {
  it('rejoindre un autre club quitte l’ancien (un club par supporter en V1)', async () => {
    const a = await createClub('Club A');
    const b = await createClub('Club B');
    const fan = await createUser('Fan');

    expect((await asUser(fan).put('/api/me/club').send({ clubId: a })).status).toBe(200);
    const switched = await asUser(fan).put('/api/me/club').send({ clubId: b });
    expect(switched.body.clubs.map((c: { id: string }) => c.id)).toEqual([b]);
  });

  it('un modérateur garde son club de modération en rejoignant un autre club', async () => {
    const a = await createClub('Club A');
    const b = await createClub('Club B');
    const mod = await createUser('Modérateur');
    await join(mod, a, 'moderator');

    const res = await asUser(mod).put('/api/me/club').send({ clubId: b });
    expect(res.body.clubs.map((c: { id: string }) => c.id).sort()).toEqual([a, b].sort());
  });

  it('rejoindre un club inexistant : 404', async () => {
    const fan = await createUser('Fan');
    const res = await asUser(fan).put('/api/me/club').send({ clubId: '00000000-0000-0000-0000-000000000000' });
    expect(res.status).toBe(404);
  });

  it('langue : fr, en, nl ou bg seulement', async () => {
    const fan = await createUser('Fan');
    expect((await asUser(fan).patch('/api/me').send({ locale: 'en' })).body.locale).toBe('en');
    expect((await asUser(fan).patch('/api/me').send({ locale: 'nl' })).body.locale).toBe('nl');
    expect((await asUser(fan).patch('/api/me').send({ locale: 'bg' })).body.locale).toBe('bg');
    expect((await asUser(fan).patch('/api/me').send({ locale: 'ar' })).body.locale).toBe('ar');
    expect((await asUser(fan).patch('/api/me').send({ locale: 'de' })).status).toBe(400);
  });
});
