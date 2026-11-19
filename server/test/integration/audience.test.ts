// Mesure d'audience anonyme et statistiques de l'administrateur.
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/client';
import { user, visitDaily, visitSalt, visitUnique } from '../../src/db/schema';
import { resetAdminCache } from '../../src/services/admin';
import { forgetPastVisitors, recordVisit } from '../../src/services/audience';
import { flushBackground } from '../../src/services/background';
import { asUser, createUser, join, rivalry } from './fixtures';

const PHONE = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36';
const LAPTOP = 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131 Safari/537.36';
const today = () => new Date().toISOString().slice(0, 10);

beforeEach(() => {
  process.env.ADMIN_EMAILS = 'stats@fantravel.test';
  resetAdminCache();
});

describe('mesure d’audience (intégration)', () => {
  it('un visiteur compte une fois par jour, ses pages vues toutes ; les robots pas du tout', async () => {
    expect(await recordVisit({ ip: '1.2.3.4', userAgent: PHONE, signedIn: false })).toBe(true);
    expect(await recordVisit({ ip: '1.2.3.4', userAgent: PHONE, signedIn: false })).toBe(false);
    expect(await recordVisit({ ip: '1.2.3.4', userAgent: LAPTOP, signedIn: true })).toBe(true);
    expect(await recordVisit({ ip: '5.6.7.8', userAgent: 'Googlebot/2.1', signedIn: false })).toBe(false);

    const [day] = await db.select().from(visitDaily).where(eq(visitDaily.day, today()));
    expect(day).toMatchObject({ visitors: 2, pageviews: 3, signedInVisitors: 1 });
  });

  it('aucune adresse IP stockée, et les empreintes disparaissent le lendemain', async () => {
    await recordVisit({ ip: '9.9.9.9', userAgent: PHONE, signedIn: false });
    const prints = await db.select().from(visitUnique);
    expect(JSON.stringify(prints)).not.toContain('9.9.9.9');

    const tomorrow = new Date(Date.now() + 86_400_000);
    expect(await forgetPastVisitors(tomorrow)).toBe(1);
    expect(await db.select().from(visitUnique)).toHaveLength(0);
    expect(await db.select().from(visitSalt)).toHaveLength(0);
    // Les totaux, eux, restent.
    expect(await db.select().from(visitDaily)).toHaveLength(1);
  });

  it('POST /api/v compte une page vue, avec ou sans compte', async () => {
    const fan = await createUser('Fan');
    expect((await asUser(null).post('/api/v').set('User-Agent', PHONE)).status).toBe(204);
    expect((await asUser(fan).post('/api/v').set('User-Agent', LAPTOP)).status).toBe(204);
    await flushBackground(); // enregistrement après la réponse
    const [day] = await db.select().from(visitDaily).where(eq(visitDaily.day, today()));
    expect(day.pageviews).toBe(2);
    expect(day.signedInVisitors).toBe(1);
  });

  it('statistiques réservées à l’administrateur', async () => {
    const { home, homeFan } = await rivalry();
    const boss = await createUser('Stats');
    await db.update(user).set({ email: 'stats@fantravel.test' }).where(eq(user.id, boss));
    await join(await createUser('Autre'), home);
    await asUser(homeFan).post(`/api/clubs/${home}/posts`).send({ body: 'Premier post' });
    await recordVisit({ ip: '1.1.1.1', userAgent: PHONE, signedIn: false });

    expect((await asUser(homeFan).get('/api/admin/stats')).status).toBe(403);
    const res = await asUser(boss).get('/api/admin/stats');
    expect(res.status).toBe(200);
    expect(res.body.totals).toMatchObject({ users: 4, posts: 1, followedClubs: 2 });
    expect(res.body.daily).toHaveLength(30);
    expect(res.body.daily[29]).toMatchObject({ day: today(), visitors: 1, signups: 4, posts: 1 });
    expect(res.body.topClubs[0]).toMatchObject({ id: home, members: 2 });
  });
});
