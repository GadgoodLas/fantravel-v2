// Page match : règles du salon testables sans base de données.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { roomName } from '../src/realtime';
import { isActiveModerator, isMatchDay } from '../src/services/matchRoom';
import { optionalText } from '../src/routes/matches';
import { isSafeRedirect } from '../src/auth';

const app = createApp();
const MATCH = '33333333-3333-3333-3333-333333333333';
const CLUB = '44444444-4444-4444-4444-444444444444';

describe('page match', () => {
  it('sépare les salons par club', () => {
    expect(roomName(MATCH, CLUB)).toBe(`match:${MATCH}:club:${CLUB}`);
    expect(roomName(MATCH, 'autre-club')).not.toBe(roomName(MATCH, CLUB));
  });

  it('« Je suis au stade » seulement de 6 h avant à 3 h après le coup d’envoi', () => {
    const kickoff = new Date('2026-11-26T20:00:00Z');
    expect(isMatchDay(kickoff, new Date('2026-11-26T14:00:00Z'))).toBe(true);
    expect(isMatchDay(kickoff, new Date('2026-11-26T23:00:00Z'))).toBe(true);
    expect(isMatchDay(kickoff, new Date('2026-11-26T13:59:00Z'))).toBe(false);
    expect(isMatchDay(kickoff, new Date('2026-11-27T00:01:00Z'))).toBe(false);
  });

  it("un modérateur doit avoir une vérification en cours", () => {
    const now = new Date('2026-11-18T12:00:00Z');
    expect(isActiveModerator({ role: 'moderator', verifiedUntil: new Date('2027-07-31') }, now)).toBe(true);
    expect(isActiveModerator({ role: 'moderator', verifiedUntil: new Date('2026-01-01') }, now)).toBe(false);
    expect(isActiveModerator({ role: 'moderator', verifiedUntil: null }, now)).toBe(false);
    expect(isActiveModerator({ role: 'fan', verifiedUntil: new Date('2027-07-31') }, now)).toBe(false);
    expect(isActiveModerator(null, now)).toBe(false);
  });

  it('répond 404 pour un salon invalide', async () => {
    expect((await request(app).get(`/api/matches/pas-un-id/room?clubId=${CLUB}`)).status).toBe(404);
    expect((await request(app).get(`/api/matches/${MATCH}/room?clubId=pas-un-id`)).status).toBe(404);
  });

  it('exige une connexion pour agir dans le salon', async () => {
    expect((await request(app).put(`/api/matches/${MATCH}/attendance`).send({ clubId: CLUB, status: 'going' })).status).toBe(401);
    expect((await request(app).post(`/api/matches/${MATCH}/messages`).send({ clubId: CLUB, body: 'Allez !' })).status).toBe(401);
    expect(
      (await request(app).post(`/api/matches/${MATCH}/meetups`).send({ clubId: CLUB, placeName: 'Bar', meetAt: '2026-11-26T18:00:00Z' })).status,
    ).toBe(401);
    expect((await request(app).get(`/api/matches/${MATCH}/meetups?clubId=${CLUB}`)).status).toBe(401);
  });

  it('fiche du stade : lecture libre mais identifiant valide, modification connectée', async () => {
    expect((await request(app).get('/api/matches/pas-un-id/stadium')).status).toBe(404);
    expect((await request(app).put(`/api/matches/${MATCH}/stadium`).send({ name: 'Stade' })).status).toBe(401);
  });

  it('fiche du stade : champs facultatifs nettoyés et limités', () => {
    expect(optionalText(undefined, 10)).toBeNull();
    expect(optionalText('   ', 10)).toBeNull();
    expect(optionalText('  Porte 7  ', 10)).toBe('Porte 7');
    expect(optionalText('x'.repeat(11), 10)).toBeUndefined();
    expect(optionalText(42, 10)).toBeUndefined();
  });

  it("la version compilée locale (port 4173) est autorisée hors production", () => {
    expect(isSafeRedirect('http://localhost:4173/')).toBe(true);
    expect(isSafeRedirect('http://localhost:4174/')).toBe(false);
  });
});
