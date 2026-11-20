// Le jour du match, l'onglet Match montre l'étape suivante en grand.
import { expect, test } from '@playwright/test';
import { openTab, reset, supporter } from './helpers';

test('jour de match : l’étape suivante en haut de l’onglet Match', async ({ browser, request }) => {
  const seed = await reset(request);
  const fan = await supporter(browser, seed, 'jourj@e2e.test');
  await openTab(fan, 'Match');
  await expect(fan.getByRole('heading', { name: /Jour de match/ })).toHaveCount(0);

  const next = (await (await fan.request.get(`/api/clubs/${seed.homeClubId}/next-match`)).json()) as { kickoffAt: string };
  // On avance l'horloge du téléphone à 3 h du coup d'envoi.
  await fan.clock.install({ time: new Date(new Date(next.kickoffAt).getTime() - 3 * 3_600_000) });
  await fan.reload();
  await openTab(fan, 'Match');
  await expect(fan.getByRole('heading', { name: /Jour de match/ })).toBeVisible();
  await expect(fan.getByText('Coup d’envoi dans 3 h 00')).toBeVisible();
  await expect(fan.getByText('Prochaine étape : le stade')).toBeVisible();
  // Le match de test n'a pas de stade connu : pas d'itinéraire à proposer.
  await expect(fan.getByRole('link', { name: /Itinéraire/ })).toHaveCount(0);
});
