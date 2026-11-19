// Admin : voir un autre club sans le rejoindre ni quitter le sien.
import { expect, test } from '@playwright/test';
import { AWAY_CLUB, HOME_CLUB, reset, supporter } from './helpers';

test('l’admin consulte et modère un autre club, puis revient au sien', async ({ browser, request }) => {
  const seed = await reset(request);
  const admin = await supporter(browser, seed, 'admin@e2e.test');

  await admin.getByRole('button', { name: 'Ouvrir le profil' }).click();
  await admin.getByRole('button', { name: /Voir un autre club/ }).click();
  await admin.getByRole('searchbox', { name: 'Rechercher un club' }).fill('Sporting');
  await admin.getByRole('button', { name: AWAY_CLUB }).click();

  await expect(admin.getByText(`Vue admin : ${AWAY_CLUB}`)).toBeVisible();
  await expect(admin.getByRole('banner').getByText(AWAY_CLUB)).toBeVisible();
  // Modérateur partout : il peut poster dans ce club.
  await expect(admin.getByRole('button', { name: /Poster/ })).toBeVisible();

  // Toujours membre de son seul club.
  const me = (await (await admin.request.get('/api/me')).json()) as { clubs: { id: string }[] };
  expect(me.clubs.map((c) => c.id)).toEqual([seed.homeClubId]);

  await admin.getByRole('button', { name: 'Revenir à mon club' }).click();
  await expect(admin.getByText(/Vue admin/)).toHaveCount(0);
  await expect(admin.getByRole('banner').getByText(HOME_CLUB)).toBeVisible();
});
