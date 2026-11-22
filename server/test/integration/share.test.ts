// Liens partagés : aperçu (titre, description, image) propre au match ou au club.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db } from '../../src/db/client';
import { club, match, stadium, visitSource } from '../../src/db/schema';
import { clubMeta, matchMeta, renderShell } from '../../src/routes/share';
import { asUser, rivalry } from './fixtures';
import { flushBackground } from '../../src/services/background';

const DIST = mkdtempSync(joinPath(tmpdir(), 'fantravel-dist-'));
writeFileSync(joinPath(DIST, 'index.html'), '<html><head><title>FanTravel</title></head><body></body></html>');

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
