// Parcours « choisir et rejoindre son club » : garde-fous qui ne demandent pas de base.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';

const app = createApp();

describe('clubs', () => {
  it('répond 404 (et pas 500) pour un identifiant de club invalide', async () => {
    expect((await request(app).get('/api/clubs/pas-un-id')).status).toBe(404);
    expect((await request(app).get('/api/clubs/pas-un-id/next-match')).status).toBe(404);
  });

  it('exige une connexion pour rejoindre un club', async () => {
    const res = await request(app)
      .put('/api/me/club')
      .send({ clubId: '00000000-0000-0000-0000-000000000000' });
    expect(res.status).toBe(401);
  });

  it('exige une connexion pour modifier son profil', async () => {
    const res = await request(app).patch('/api/me').send({ locale: 'en' });
    expect(res.status).toBe(401);
  });
});
