// Parcours critique « connexion » : ce qui doit toujours être vrai.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { isSafeRedirect } from '../src/auth';

const app = createApp();

describe('connexion', () => {
  it('monte Better Auth sur /api/auth', async () => {
    const res = await request(app).get('/api/auth/ok');
    expect(res.status).toBe(200);
  });

  it('refuse /api/me sans session', async () => {
    const res = await request(app).get('/api/me');
    expect(res.status).toBe(401);
  });

  it("n'a plus de connexion simulée par email (/sso)", async () => {
    const res = await request(app)
      .post('/api/auth/sso')
      .set('Origin', 'http://localhost:5173')
      .send({ provider: 'google', email: 'quelquun@gmail.com' });
    expect(res.status).toBe(404);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('refuse la création de compte par mot de passe', async () => {
    const res = await request(app)
      .post('/api/auth/sign-up/email')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'quelquun@gmail.com', password: 'motdepasse123', name: 'Test' });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('refuse un retour de connexion vers un site inconnu', async () => {
    const res = await request(app)
      .post('/api/auth/sign-in/social')
      .set('Origin', 'http://localhost:5173')
      .send({ provider: 'google', callbackURL: 'https://site-pirate.example/' });
    expect(res.status).toBe(403);
  });

  it('refuse un lien magique qui renverrait vers un site inconnu', async () => {
    const res = await request(app)
      .post('/api/auth/sign-in/magic-link')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'quelquun@gmail.com', callbackURL: 'https://site-pirate.example/' });
    expect(res.status).toBe(403);
  });

  it("annonce les moyens de connexion disponibles", async () => {
    const res = await request(app).get('/api/config');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ auth: { google: true, magicLink: true }, uploads: { images: true } });
    expect(res.body.push.publicKey).toMatch(/^B[A-Za-z0-9_-]{86}$/);
  });

  it("n'accepte que des adresses de retour vers l'app", () => {
    expect(isSafeRedirect(undefined)).toBe(true);
    expect(isSafeRedirect('/club/123')).toBe(true);
    expect(isSafeRedirect('http://localhost:5173/')).toBe(true);
    expect(isSafeRedirect('//site-pirate.example')).toBe(false);
    expect(isSafeRedirect('/\\site-pirate.example')).toBe(false);
    expect(isSafeRedirect('https://site-pirate.example/')).toBe(false);
    expect(isSafeRedirect('http://localhost:5173.site-pirate.example/')).toBe(false);
    expect(isSafeRedirect('javascript:alert(1)')).toBe(false);
  });
});
