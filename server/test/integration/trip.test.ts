// Fiche du déplacement : droits, contrôle des champs, « Préviens-moi », page publique et sitemap.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import { eq } from 'drizzle-orm';
import express from 'express';
import request from 'supertest';
import * as webpush from 'web-push';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/db/client';
import { match, matchFollow, matchTrip, moderationLog, stadium, user } from '../../src/db/schema';
import { matchMeta, shareRouter } from '../../src/routes/share';
import { flushBackground } from '../../src/services/background';
import { sendEmail } from '../../src/services/email';
import { runRetention } from '../../src/services/retention';
import { DAILY_ALERT_EMAILS, resetAlertEmails } from '../../src/services/tripNotifications';
import { asUser, createUser, join, rivalry } from './fixtures';

vi.mock('web-push', () => ({ sendNotification: vi.fn(async () => ({ statusCode: 201 })) }));
vi.mock('../../src/services/email', async (original) => ({
  ...(await original<typeof import('../../src/services/email')>()),
  sendEmail: vi.fn(async () => undefined),
}));

const push = vi.mocked(webpush.sendNotification);
const email = vi.mocked(sendEmail);

const DIST = mkdtempSync(joinPath(tmpdir(), 'fantravel-dist-'));
writeFileSync(joinPath(DIST, 'index.html'), '<html><head><title>FanTravel</title></head><body></body></html>');
const web = express().use(shareRouter(DIST));

const SHEET = {
  awayStatus: 'allowed',
  ticketCount: 780,
  ticketInfo: 'Retrait lundi',
  entrance: 'Porte Nord',
  gatesOpenMinutes: 90,
  transport: 'Bus 3',
  notes: 'Pièce d’identité',
  sourceUrl: 'https://www.club.example/awaydays',
  expectedOn: null,
};

async function setup() {
  const r = await rivalry();
  const moderator = await createUser('Modérateur visiteur');
  await join(moderator, r.away, 'moderator');
  return { ...r, moderator, url: `/api/matches/${r.matchId}` };
}

beforeEach(() => {
  push.mockClear();
  email.mockClear();
  resetAlertEmails();
});

describe('fiche du déplacement (intégration)', () => {
  it('modérateurs du club visiteur seulement ; lecture publique ; propre au match', async () => {
    const { home, homeFan, awayFan, moderator, matchId, url } = await setup();
    const homeModerator = await createUser('Modérateur adverse');
    await join(homeModerator, home, 'moderator');

    expect((await asUser(null).put(`${url}/trip`).send(SHEET)).status).toBe(401);
    for (const id of [homeFan, awayFan, homeModerator]) expect((await asUser(id).put(`${url}/trip`).send(SHEET)).status).toBe(403);
    expect((await asUser(moderator).put(`${url}/trip`).send(SHEET)).status).toBe(200);

    const seen = (await asUser(null).get(`${url}/stadium`)).body;
    expect(seen).toMatchObject({ stadium: null, canEditTrip: false, following: false, trip: { ticketCount: 780, entrance: 'Porte Nord' } });
    expect(seen.trip.updatedBy).toBeUndefined();
    expect((await asUser(moderator).get(`${url}/stadium`)).body.canEditTrip).toBe(true);

    // Remplacée en entier, jamais en double ; le prochain match annonce l'interdiction.
    await asUser(moderator).put(`${url}/trip`).send({ awayStatus: 'banned', sourceUrl: SHEET.sourceUrl });
    const [row, ...others] = await db.select().from(matchTrip).where(eq(matchTrip.matchId, matchId));
    expect(others).toHaveLength(0);
    expect(row).toMatchObject({ awayStatus: 'banned', entrance: null, ticketCount: null });
    expect((await asUser(null).get(`/api/clubs/${home}/next-match`)).body.awayStatus).toBe('banned');
    expect((await db.select().from(moderationLog)).map((l) => l.action)).toEqual(['trip_updated', 'trip_updated']);
  });

  it('refuse une source absente ou dangereuse et les valeurs hors limites', async () => {
    const { moderator, url } = await setup();
    for (const wrong of [
      { sourceUrl: '' },
      { sourceUrl: 'javascript:alert(1)' },
      { sourceUrl: 'http://club.example' },
      { sourceUrl: 'https://club.example@pirate.example' },
      { awayStatus: 'peut-être' },
      { ticketCount: -1 },
      { gatesOpenMinutes: 999 },
      { expectedOn: '2027-02-31' },
      { notes: 'x'.repeat(1001) },
    ]) {
      expect((await asUser(moderator).put(`${url}/trip`).send({ ...SHEET, ...wrong })).status, JSON.stringify(wrong).slice(0, 60)).toBe(400);
    }
    expect((await asUser(moderator).put('/api/matches/pas-un-id/trip').send(SHEET)).status).toBe(404);
  });

  it('« Préviens-moi » : notification, sinon email, dans la langue du compte ; pas à l’auteur ni sans la case', async () => {
    const { away, homeFan, awayFan, moderator, url } = await setup();
    const phone = await createUser('Avec téléphone');
    await join(phone, away);
    await asUser(phone).post('/api/me/push').send({ endpoint: 'https://push.example/phone', keys: { p256dh: 'BKey', auth: 'authKey' } });
    await db.update(user).set({ locale: 'nl' }).where(eq(user.id, awayFan));

    expect((await asUser(null).put(`${url}/follow`)).status).toBe(401);
    expect((await asUser(homeFan).put(`${url}/follow`)).status).toBe(403);
    for (const id of [awayFan, awayFan, phone, moderator]) expect((await asUser(id).put(`${url}/follow`)).status).toBe(204);
    expect((await asUser(awayFan).get(`${url}/stadium`)).body.following).toBe(true);

    await asUser(moderator).put(`${url}/trip`).send(SHEET);
    await flushBackground();
    expect(push).not.toHaveBeenCalled();
    expect(email).not.toHaveBeenCalled();

    await asUser(moderator).put(`${url}/trip`).send({ ...SHEET, notify: true });
    await flushBackground();
    expect(push).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(push.mock.calls[0][1]))).toMatchObject({ title: '🧳 Infos du déplacement', url: '/?tab=trip' });
    expect(email).toHaveBeenCalledTimes(1);
    expect(email.mock.calls[0][0]).toMatchObject({ to: `${awayFan}@test.local`, subject: 'Info over de uitwedstrijd: Club Domicile – Club Extérieur' });
    expect(email.mock.calls[0][0].text).toContain('src=alerte');

    // Arrêté : plus rien.
    await asUser(awayFan).delete(`${url}/follow`);
    await asUser(moderator).put(`${url}/trip`).send({ ...SHEET, notify: true });
    await flushBackground();
    expect(email).toHaveBeenCalledTimes(1);
  });

  it('les alertes laissent des emails pour les liens de connexion (plafond du jour)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { away, moderator, matchId } = await setup();
      const ids = await Promise.all(Array.from({ length: DAILY_ALERT_EMAILS + 2 }, () => createUser()));
      await db.insert(matchFollow).values(ids.map((userId) => ({ userId, matchId })));
      const { notifyTripUpdated } = await import('../../src/services/tripNotifications');
      await notifyTripUpdated({ matchId, awayClubId: away, updatedBy: moderator }, 0);
      expect(email).toHaveBeenCalledTimes(DAILY_ALERT_EMAILS);
      expect(warn).toHaveBeenCalledOnce();
    } finally {
      warn.mockRestore();
    }
  });

  it('« Préviens-moi » : dans l’export, effacé 30 jours après le match et avec le compte', async () => {
    const { awayFan, moderator, matchId, url } = await setup();
    await asUser(awayFan).put(`${url}/follow`);
    await asUser(moderator).put(`${url}/follow`);
    const { exportAccount, deleteAccount } = await import('../../src/services/account');
    expect((await exportAccount(awayFan)).tripAlerts).toMatchObject([{ matchId }]);
    await deleteAccount(awayFan);
    expect(await db.select().from(matchFollow)).toHaveLength(1);

    // Compte du modérateur supprimé : la fiche reste, sans son nom.
    await asUser(moderator).put(`${url}/trip`).send(SHEET);
    await db.update(match).set({ kickoffAt: new Date(Date.now() - 31 * 24 * 3_600_000) }).where(eq(match.id, matchId));
    expect((await runRetention()).follows).toBe(1);
    await deleteAccount(moderator);
    expect((await db.select().from(matchTrip))[0].updatedBy).toBeNull();
  });

  it('page publique : contenu lisible sans JavaScript, échappé, hors des moteurs sans fiche ou après le match', async () => {
    const { home, away, moderator, matchId, url } = await setup();
    const page = async (hl = 'fr') => (await request(web).get(`/deplacement/${matchId}?hl=${hl}`)).text;
    expect(await page()).toContain('content="noindex"');
    expect(await page('nl')).toContain('<title>Club Domicile – Club Extérieur: kaarten');
    expect((await request(web).get('/sitemap.xml')).text).not.toContain(matchId);

    const [s] = await db.insert(stadium).values({ name: 'Arena', city: 'Stavanger', awayGate: 'Porte habituelle', bannedItems: 'Fumigènes' }).returning({ id: stadium.id });
    await db.update(match).set({ stadiumId: s.id }).where(eq(match.id, matchId));
    await asUser(moderator).put(`${url}/trip`).send({ ...SHEET, notes: '<script>alert(1)</script>' });

    const nl = await page('nl');
    expect(nl).toContain('<html lang="nl" dir="ltr">');
    expect(nl).toContain('<title>Supporters van Club Extérieur in Stavanger');
    expect(nl).toContain('Porte Nord');
    expect(nl).not.toContain('Porte habituelle');
    expect(nl).toContain('780');
    expect(nl).toContain('Fumigènes');
    expect(nl).not.toContain('noindex');
    expect(nl).not.toContain('<script');
    expect(nl).toContain(`/m/${matchId}?c=${away}&amp;src=google&amp;hl=nl`);
    expect(await page('ar')).toContain('dir="rtl"');

    const sitemap = await request(web).get('/sitemap.xml');
    expect(sitemap.headers['content-type']).toContain('xml');
    expect(sitemap.text).toContain(`/deplacement/${matchId}?hl=nl`);
    expect((await request(web).get('/robots.txt')).text).toMatch(/Sitemap: http.*\/sitemap\.xml/);
    expect((await request(web).get('/deplacement/pas-un-id')).status).toBe(404);

    // Aperçu partagé : l'entrée de ce match, puis l'interdiction, pour les visiteurs seulement.
    expect((await matchMeta(matchId, away))!.description).toContain('Porte visiteurs : Porte Nord.');
    await asUser(moderator).put(`${url}/trip`).send({ ...SHEET, awayStatus: 'banned' });
    expect((await matchMeta(matchId, away))!.description).toMatch(/^Déplacement interdit aux supporters visiteurs\. /);
    expect((await matchMeta(matchId, home))!.description).not.toContain('interdit');

    await db.update(match).set({ kickoffAt: new Date(Date.now() - 24 * 3_600_000) }).where(eq(match.id, matchId));
    expect(await page()).toContain('content="noindex"');
    expect((await request(web).get('/sitemap.xml')).text).not.toContain(matchId);
  });
});
