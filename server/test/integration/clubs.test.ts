// Fiche club : signale s'il a déjà un modérateur vérifié (sinon l'app invite à le devenir).
import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetGuestLimits } from '../../src/services/guests';
import { asUser, createClub, createUser, join, rivalry } from './fixtures';

beforeEach(resetGuestLimits);

describe('fiche club (intégration)', () => {
  it('hasModerator : seulement un modérateur vérifié en cours de validité', async () => {
    const clubId = await createClub('Club sans modérateur');
    const fan = await createUser('Supporter');
    await join(fan, clubId);
    const expired = await createUser('Ancien modérateur');
    await join(expired, clubId, 'expired-moderator');
    expect((await asUser(null).get(`/api/clubs/${clubId}`)).body).toMatchObject({ memberCount: 2, hasModerator: false });

    const moderator = await createUser('Modérateur');
    await join(moderator, clubId, 'moderator');
    expect((await asUser(null).get(`/api/clubs/${clubId}`)).body.hasModerator).toBe(true);
  });
});

describe('prochain match (intégration)', () => {
  it('donne le nombre public de supporters du club qui y vont, comptes et invités, sans compte', async () => {
    const { home, away, homeFan, matchId } = await rivalry();
    const next = (clubId: string) => asUser(null).get(`/api/clubs/${clubId}/next-match`);
    expect((await next(home)).body).toMatchObject({ id: matchId, goingCount: 0 });

    await asUser(homeFan).put(`/api/matches/${matchId}/attendance`).send({ clubId: home, status: 'going' });
    await asUser(null)
      .put(`/api/matches/${matchId}/guest-attendance`)
      .set('X-Guest-Token', randomBytes(32).toString('hex'))
      .send({ clubId: home, firstName: 'Momo' });
    expect((await next(home)).body.goingCount).toBe(2);
    // Chaque club a son propre nombre.
    expect((await next(away)).body.goingCount).toBe(0);
    // Même total que le salon.
    expect((await asUser(null).get(`/api/matches/${matchId}/room?clubId=${home}`)).body.goingCount).toBe(2);
  });
});
