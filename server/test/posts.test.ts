// Parcours « fil du club » : garde-fous testables sans base de données.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { cleanBody, POST_MAX_LENGTH } from '../src/routes/posts';

const app = createApp();
const SOME_ID = '00000000-0000-0000-0000-000000000000';

describe('fil du club', () => {
  it('répond 404 pour un club invalide', async () => {
    expect((await request(app).get('/api/clubs/pas-un-id/posts')).status).toBe(404);
  });

  it('exige une connexion pour poster, réagir et commenter', async () => {
    expect((await request(app).post(`/api/clubs/${SOME_ID}/posts`).send({ body: 'Allez !' })).status).toBe(401);
    expect((await request(app).put(`/api/posts/${SOME_ID}/reaction`)).status).toBe(401);
    expect((await request(app).post(`/api/posts/${SOME_ID}/comments`).send({ body: 'Oui !' })).status).toBe(401);
    expect((await request(app).delete(`/api/posts/${SOME_ID}`)).status).toBe(401);
  });

  it('nettoie et limite le texte des posts', () => {
    expect(cleanBody('  Allez les bleus  ', POST_MAX_LENGTH)).toBe('Allez les bleus');
    expect(cleanBody('a\r\n\r\n\r\n\r\nb', POST_MAX_LENGTH)).toBe('a\n\nb');
    expect(cleanBody('   ', POST_MAX_LENGTH)).toBeNull();
    expect(cleanBody(42, POST_MAX_LENGTH)).toBeNull();
    expect(cleanBody('x'.repeat(POST_MAX_LENGTH + 1), POST_MAX_LENGTH)).toBeNull();
    expect(cleanBody('x'.repeat(POST_MAX_LENGTH), POST_MAX_LENGTH)).toHaveLength(POST_MAX_LENGTH);
  });
});
