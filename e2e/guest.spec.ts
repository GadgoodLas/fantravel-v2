// « J'y vais » sans compte : un prénom, puis retrouvé, vu des membres, annulé ou retiré.
import { expect, test } from '@playwright/test';
import { openTab, reset, supporter } from './helpers';

test('sans compte : J’y vais, retrouvé après rechargement, vu en direct par un membre, puis annulé', async ({ browser, page, request }) => {
  const seed = await reset(request);
  const fan = await supporter(browser, seed, 'membre@e2e.test');
  await openTab(fan, 'Match');
  await expect(fan.getByText('Présents (0)')).toBeVisible();

  await page.goto(`/c/${seed.homeClubId}?src=ca-e2e&tab=match`);
  await page.getByRole('button', { name: 'J\'y vais' }).click();
  await page.getByLabel('Ton prénom').fill('Momo');
  await page.getByRole('button', { name: 'J\'y vais' }).click();
  await expect(page.getByText('Momo · Tu y vas ✓')).toBeVisible();
  await expect(page.getByText('1 supporter y va')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Momo · Tu y vas ✓')).toBeVisible();
  await expect(page.getByText(/réservés aux supporters/)).toBeVisible();

  await expect(fan.getByText('Présents (1)')).toBeVisible();
  await expect(fan.getByText('invité', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Je n’y vais plus' }).click();
  await expect(page.getByRole('button', { name: 'J\'y vais' })).toBeVisible();
  await expect(fan.getByText('Présents (0)')).toBeVisible();
});

test('prénom refusé : message clair, rien n’est enregistré', async ({ page, request }) => {
  const seed = await reset(request);
  await page.goto(`/c/${seed.homeClubId}?tab=match`);
  await page.getByRole('button', { name: 'J\'y vais' }).click();
  await page.getByLabel('Ton prénom').fill('site.com');
  await page.getByRole('button', { name: 'J\'y vais' }).click();
  await expect(page.getByRole('alert')).toHaveText('Écris un prénom de 2 à 30 lettres.');
  await expect(page.getByText('Personne n’a encore dit « J’y vais »')).toBeVisible();
});

test('un modérateur retire un invité', async ({ browser, page, request }) => {
  const seed = await reset(request);
  const mod = await supporter(browser, seed, 'mod@e2e.test');
  await request.post('/api/test/moderator', { data: { email: 'mod@e2e.test', clubId: seed.homeClubId } });
  await page.goto(`/c/${seed.homeClubId}?tab=match`);
  await page.getByRole('button', { name: 'J\'y vais' }).click();
  await page.getByLabel('Ton prénom').fill('Vilain');
  await page.getByRole('button', { name: 'J\'y vais' }).click();
  await expect(page.getByText('Vilain · Tu y vas ✓')).toBeVisible();

  await mod.reload();
  await openTab(mod, 'Match');
  mod.on('dialog', (d) => d.accept());
  await mod.getByRole('button', { name: 'Retirer Vilain' }).click();
  await expect(mod.getByText('Présents (0)')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'J\'y vais' }).click();
  await page.getByLabel('Ton prénom').fill('Encore');
  await page.getByRole('button', { name: 'J\'y vais' }).click();
  await expect(page.getByRole('alert')).toHaveText('Inscription impossible pour ce match.');
});
