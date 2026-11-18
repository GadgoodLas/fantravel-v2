// Photos des posts : contrôles faits par le serveur avant tout envoi à Supabase.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { authHeaders, isOwnImagePath, sniffImageType } from '../src/services/storage';

const CLUB = '11111111-1111-1111-1111-111111111111';
const USER = 'abcDEF123';
const IMG = '22222222-2222-2222-2222-222222222222';

describe('photos', () => {
  it('reconnaît JPEG et WebP par leurs premiers octets, refuse le reste', () => {
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    const webp = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');
    expect(sniffImageType(webp)).toBe('image/webp');
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull(); // PNG
    expect(sniffImageType(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
  });

  it("n'accepte que les photos envoyées par l'auteur, pour ce club", () => {
    expect(isOwnImagePath(`${CLUB}/${USER}/${IMG}.webp`, CLUB, USER)).toBe(true);
    expect(isOwnImagePath(`${CLUB}/${USER}/${IMG}.jpg`, CLUB, USER)).toBe(true);
    expect(isOwnImagePath(`${CLUB}/autreUser/${IMG}.webp`, CLUB, USER)).toBe(false);
    expect(isOwnImagePath(`autre-club/${USER}/${IMG}.webp`, CLUB, USER)).toBe(false);
    expect(isOwnImagePath(`${CLUB}/${USER}/../${IMG}.webp`, CLUB, USER)).toBe(false);
    expect(isOwnImagePath('https://site-pirate.example/x.jpg', CLUB, USER)).toBe(false);
  });

  it('envoie les nouvelles clés Supabase en apikey seulement', () => {
    expect(authHeaders('sb_secret_abc')).toEqual({ apikey: 'sb_secret_abc' });
    expect(authHeaders('eyJhbGciOi')).toEqual({ apikey: 'eyJhbGciOi', Authorization: 'Bearer eyJhbGciOi' });
  });

  it('exige une connexion pour envoyer une photo', async () => {
    const res = await request(createApp())
      .post(`/api/clubs/${CLUB}/posts/images`)
      .set('Content-Type', 'image/jpeg')
      .send(Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
    expect(res.status).toBe(401);
  });
});
