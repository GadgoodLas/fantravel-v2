// Liens partagés : aperçu (titre, description, image) propre au match ou au club.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import { eq } from 'drizzle-orm';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { db } from '../../src/db/client';
import { attendance, club, guestAttendance, match, stadium, visitSource } from '../../src/db/schema';
import { clubMeta, clubNextMatchMeta, matchMeta, renderShell, shareRouter } from '../../src/routes/share';
import { asUser, createClub, createMatch, createUser, rivalry } from './fixtures';
import { flushBackground } from '../../src/services/background';

const DIST = mkdtempSync(joinPath(tmpdir(), 'fantravel-dist-'));
writeFileSync(joinPath(DIST, 'index.html'), '<html><head><title>FanTravel</title></head><body></body></html>');

// n supporters de ce club : comptes et invités (un invité retiré ne compte pas).
async function going(matchId: string, clubId: string, accounts: number, guests: number) {
  for (let i = 0; i < accounts; i++) await db.insert(attendance).values({ userId: await createUser(), matchId, clubId, status: 'going' });
  for (let i = 0; i < guests; i++) {
    await db.insert(guestAttendance).values({ matchId, clubId, firstName: 'Invité', tokenHash: `h_${crypto.randomUUID()}` });
  }
  await db.insert(guestAttendance).values({ matchId, clubId, firstName: 'Retiré', tokenHash: `h_${crypto.randomUUID()}`, removedAt: new Date() });
}

describe('liens partagés (intégration)', () => {
  it('déplacement : titre avec la ville du stade, porte visiteurs, lien vers le club', async () => {
    const { home, away, matchId } = await rivalry();
    const [s] = await db.insert(stadium).values({ name: 'Stade Vélodrome', city: 'Marseille', awayGate: 'Porte 7' }).returning({ id: stadium.id });
    await db.update(match).set({ stadiumId: s.id }).where(eq(match.id, matchId));
    const [{ name: homeName }] = await db.select({ name: club.name }).from(club).where(eq(club.id, home));

    const meta = await matchMeta(matchId, away);
    expect(meta!.title).toMatch(/^Déplacement à Marseille : /);
    expect(meta!.title).toContain(homeName);
    expect(meta!.description).toContain('Porte visiteurs : Porte 7');
    expect(meta!.url).toMatch(new RegExp(`/m/${matchId}\\?c=${away}$`));

    const html = renderShell(DIST, meta!);
    expect(html).toContain('<title>Déplacement à Marseille');
    expect(html).toContain('property="og:image"');
    expect(html).toContain('/og.png');
  });

  it('invitation : nom du club ; identifiants inconnus ou invalides ignorés', async () => {
    const { home } = await rivalry();
    expect((await clubMeta(home))!.title).toMatch(/^Rejoins les supporters de /);
    expect(await clubMeta('pas-un-uuid')).toBeNull();
    // Aperçu dans la langue du public visé.
    expect((await clubMeta(home, 'ar'))!.title).toMatch(/^انضم إلى جماهير /);
    expect((await clubMeta(home, 'nl'))!.title).toMatch(/^Sluit je aan bij de supporters van /);
    expect((await clubMeta(home, 'bg'))!.lang).toBe('bg');
    expect(await matchMeta('00000000-0000-4000-8000-000000000000', null)).toBeNull();
  });

  it('nombre de supporters du club dans l’aperçu du match, même seuil que l’app, en 5 langues', async () => {
    const { home, away, matchId } = await rivalry();
    // Sous le seuil : pas de chiffre, l'invitation à être parmi les premiers.
    await going(matchId, away, 1, 1);
    expect((await matchMeta(matchId, away))!.description).toMatch(/^Sois parmi les premiers à dire « J’y vais »\. /);
    expect((await matchMeta(matchId, away))!.description).not.toMatch(/\d supporters?/);

    // Comptes et invités additionnés ; les supporters de l'autre camp ne comptent pas.
    await going(matchId, away, 19, 4);
    await going(matchId, home, 7, 0);
    expect((await matchMeta(matchId, away))!.description).toMatch(/^25 supporters y vont\. /);
    expect((await matchMeta(matchId, home))!.description).toMatch(/^7 supporters y vont\. /);
    expect((await matchMeta(matchId, away, 'en'))!.description).toMatch(/^25 fans are going\. /);
    expect((await matchMeta(matchId, away, 'nl'))!.description).toMatch(/^25 supporters gaan\. /);
    expect((await matchMeta(matchId, away, 'bg'))!.description).toMatch(/^25 фенове отиват\. /);
    expect((await matchMeta(matchId, away, 'ar'))!.description).toMatch(/^سيذهب 25 مشجعًا\. /);
    // L'adresse relue par Facebook garde la langue.
    expect((await matchMeta(matchId, away, 'ar'))!.url).toMatch(new RegExp(`/m/${matchId}\\?c=${away}&hl=ar$`));

    // Sans club : pas de nombre (les deux camps ne s'additionnent pas).
    const neutral = (await matchMeta(matchId, null))!.description;
    expect(neutral).not.toMatch(/supporters y vont|premiers/);

    // Match passé : plus de nombre.
    await db.update(match).set({ kickoffAt: new Date(Date.now() - 24 * 3_600_000) }).where(eq(match.id, matchId));
    expect((await matchMeta(matchId, away))!.description).not.toMatch(/supporters y vont|premiers/);
  });

  it('lien de campagne (/c/…?tab=match) : aperçu du prochain match, sinon celui du club', async () => {
    const lonely = await createClub('Club Sans Match');
    expect((await clubNextMatchMeta(lonely, 'nl'))!.title).toMatch(/^Sluit je aan bij de supporters van /);

    const { away, matchId } = await rivalry();
    // Un match plus lointain n'est pas le prochain.
    await createMatch(away, await createClub('Club Lointain'), new Date(Date.now() + 30 * 24 * 3_600_000));
    await going(matchId, away, 3, 0);
    const meta = (await clubNextMatchMeta(away, 'ar'))!;
    expect(meta.title).toContain('Club Domicile');
    expect(meta.description).toMatch(/^سيذهب 3 مشجعين\. /);
    expect(meta.url).toMatch(new RegExp(`/c/${away}\\?tab=match&hl=ar$`));

    // Par la route, avec le HTML rendu.
    const web = express().use(shareRouter(DIST));
    const html = (await request(web).get(`/c/${away}?src=ca-fb&tab=match&hl=ar`)).text;
    expect(html).toContain('<meta property="og:description" content="سيذهب 3 مشجعين.');
    expect(html).toContain('<meta property="og:locale" content="ar_AR" />');
    // Sans tab=match : l'invitation à rejoindre le club, inchangée.
    expect((await request(web).get(`/c/${away}`)).text).toContain('<title>Rejoins les supporters de Club Extérieur');
    // Lien de partage d'un match.
    const shared = (await request(web).get(`/m/${matchId}?c=${away}&src=partage`)).text;
    expect(shared).toContain('<meta name="description" content="3 supporters y vont.');
  });

  it('les balises sont échappées (pas d’injection de HTML par un nom de club)', async () => {
    const html = renderShell(DIST, { title: '"><script>alert(1)</script>', description: 'x', url: 'https://fantravel.app/' });
    expect(html).not.toContain('<script>alert(1)</script>');
  });

  it('la source d’une visite (?src=…) est comptée, une fausse source ignorée', async () => {
    const ua = 'Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile';
    await asUser(null).post('/api/v').set('User-Agent', ua).send({ src: 'TikTok' });
    await asUser(null).post('/api/v').set('User-Agent', ua).send({ src: 'tiktok' });
    await flushBackground();
    await new Promise((r) => setTimeout(r, 100));
    const rows = await db.select().from(visitSource);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: 'tiktok', arrivals: 2 });
  });
});
