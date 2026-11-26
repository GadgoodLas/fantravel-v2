// En-têtes de sécurité sur les réponses de l'API et des pages.
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db } from '../../src/db/client';
import { asUser } from './fixtures';

describe('en-têtes de sécurité (intégration)', () => {
  it('politique de contenu, anti-cadre et anti-reniflage sur chaque réponse', async () => {
    const res = await asUser(null).get('/api/config');
    const csp = res.headers['content-security-policy'];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('RLS activée sur toutes les tables du schéma public (fermées à l’API publique de Supabase)', async () => {
    const res = await db.execute(sql`select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity order by 1`);
    expect(res.rows.map((r) => r.name)).toEqual([]);
  });
});
