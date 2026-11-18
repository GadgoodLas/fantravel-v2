// Le salon du match : présence et messages en direct entre deux supporters.
import { expect, test } from '@playwright/test';
import { openTab, reset, supporter } from './helpers';

test('« J’y vais » et messages en direct dans le salon', async ({ browser, request }) => {
  const seed = await reset(request);
  const alice = await supporter(browser, seed, 'alice@e2e.test');
  const bruno = await supporter(browser, seed, 'bruno@e2e.test');

  await openTab(alice, 'Match');
  await openTab(bruno, 'Match');

  await alice.getByRole('button', { name: 'J\'y vais' }).click();
  await expect(alice.getByRole('button', { name: 'Tu y vas ✓' })).toBeVisible();
  // La présence arrive chez l'autre supporter sans recharger.
  await expect(bruno.getByText('1 supporter y va')).toBeVisible();

  await alice.getByPlaceholder('Écris aux supporters…').fill('On se retrouve où avant le match ?');
  await alice.getByRole('button', { name: 'Envoyer' }).click();
  await expect(bruno.getByText('On se retrouve où avant le match ?')).toBeVisible();

  await bruno.getByPlaceholder('Écris aux supporters…').fill('Devant la gare, 18 h');
  await bruno.keyboard.press('Enter');
  await expect(alice.getByText('Devant la gare, 18 h')).toBeVisible();
});
