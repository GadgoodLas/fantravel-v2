// Redirection vers l'adresse officielle de l'app.
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';

afterEach(() => {
  delete process.env.CANONICAL_URL;
});

describe('adresse officielle', () => {
  it('redirige les autres adresses, chemin compris', async () => {
    process.env.CANONICAL_URL = 'https://fantravel.app';
    const res = await request(createApp()).get('/confidentialite.html?x=1').set('Host', 'fantravel.onrender.com');
    expect(res.status).toBe(301);
    expect(res.headers.location).toBe('https://fantravel.app/confidentialite.html?x=1');
  });

  it('laisse passer l’adresse officielle et le contrôle de santé', async () => {
    process.env.CANONICAL_URL = 'https://fantravel.app';
    const app = createApp();
    // Le contrôle de santé de Render passe par l'adresse interne : jamais redirigé.
    expect((await request(app).get('/api/health').set('Host', 'fantravel.onrender.com')).status).not.toBe(301);
    expect((await request(app).get('/api/config').set('Host', 'fantravel.app')).status).toBe(200);
  });

  it('sans adresse officielle : aucune redirection', async () => {
    expect((await request(createApp()).get('/api/config').set('Host', 'n-importe-quoi.example')).status).toBe(200);
  });
});
