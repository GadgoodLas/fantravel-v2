// En-têtes de sécurité sur les réponses de l'API et des pages.
import { describe, expect, it } from 'vitest';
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
});
