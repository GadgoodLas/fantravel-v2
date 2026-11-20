// Fiche club : signale s'il a déjà un modérateur vérifié (sinon l'app invite à le devenir).
import { describe, expect, it } from 'vitest';
import { asUser, createClub, createUser, join } from './fixtures';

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
