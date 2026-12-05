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

describe('conversion par source (intégration)', () => {
  it('la source n’est notée qu’une fois, et seulement pour un compte tout neuf', async () => {
    const fan = await createUser('Recrue');
    expect((await asUser(fan).patch('/api/me').send({ source: 'ca-fb' })).body.source).toBe('ca-fb');
    expect((await asUser(fan).patch('/api/me').send({ source: 'psv' })).body.source).toBe('ca-fb');

    const veteran = await createUser('Ancien');
    await db.update(user).set({ createdAt: new Date(Date.now() - 3 * 86_400_000) }).where(eq(user.id, veteran));
    expect((await asUser(veteran).patch('/api/me').send({ source: 'ca' })).body.source).toBeNull();
    // Une source mal formée est ignorée.
    const other = await createUser('Autre');
    expect((await asUser(other).patch('/api/me').send({ source: '<script>' })).body.source).toBeNull();
  });

  it('stats : visites, comptes créés et « J’y vais » par source', async () => {
    const { home, homeFan, matchId } = await rivalry();
    const boss = await createUser('Stats');
    await db.update(user).set({ email: 'stats@fantravel.test' }).where(eq(user.id, boss));
    resetAdminCache();
    await asUser(homeFan).patch('/api/me').send({ source: 'ca' });
    const second = await createUser('Deuxième');
    await join(second, home);
    await asUser(second).patch('/api/me').send({ source: 'ca' });
    await asUser(homeFan).put(`/api/matches/${matchId}/attendance`).send({ clubId: home, status: 'going' });
    await asUser(null).post('/api/v').set('User-Agent', PHONE).send({ src: 'ca' });
    await asUser(null).post('/api/v/match').set('User-Agent', PHONE).send({ src: 'ca' });
    // Robot ou source mal formée : pas comptés.
    await asUser(null).post('/api/v/match').set('User-Agent', 'Googlebot/2.1').send({ src: 'ca' });
    expect((await asUser(null).post('/api/v/match').set('User-Agent', PHONE).send({ src: '<script>' })).status).toBe(204);
    await flushBackground();

    const res = await asUser(boss).get('/api/admin/stats');
    expect(res.body.sources).toContainEqual({ source: 'ca', arrivals: 1, matchViews: 1, guests: 0, converted: 0, accounts: 2, going: 1 });
  });
});
