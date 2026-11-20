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

test('« J’y vais » reste coché après un changement d’onglet et un rechargement', async ({ browser, request }) => {
  const seed = await reset(request);
  const fan = await supporter(browser, seed, 'fidele@e2e.test');
  await openTab(fan, 'Match');
  await fan.getByRole('button', { name: 'J\'y vais' }).click();
  await expect(fan.getByRole('button', { name: 'Tu y vas ✓' })).toBeVisible();

  await openTab(fan, 'Mon club');
  await openTab(fan, 'Match');
  await expect(fan.getByRole('button', { name: 'Tu y vas ✓' })).toBeVisible();

  await fan.reload();
  await openTab(fan, 'Match');
  await expect(fan.getByRole('button', { name: 'Tu y vas ✓' })).toBeVisible();
});

test('après « J’y vais », l’image story se télécharge ; la checklist reste cochée', async ({ browser, request }) => {
  const seed = await reset(request);
  const fan = await supporter(browser, seed, 'story@e2e.test');
  await openTab(fan, 'Match');
  await expect(fan.getByRole('button', { name: /Partager en story/ })).toHaveCount(0);
  await fan.getByRole('button', { name: 'J\'y vais' }).click();

  // Sur ordinateur, pas de partage de fichiers : l'image est téléchargée.
  const download = fan.waitForEvent('download');
  await fan.getByRole('button', { name: /Partager en story/ }).click();
  expect((await download).suggestedFilename()).toBe('fantravel-ik-ga.png');
  await expect(fan.getByText('Image enregistrée')).toBeVisible();

  await openTab(fan, 'Déplacement');
  await expect(fan.getByRole('heading', { name: /Mon déplacement/ })).toBeVisible();
  await expect(fan.getByText(/Coup d’envoi dans/)).toBeVisible();
  const ticket = fan.getByRole('checkbox', { name: 'Billet sur mon téléphone ou imprimé' });
  await ticket.check();
  await fan.reload();
  await openTab(fan, 'Déplacement');
  await expect(fan.getByRole('checkbox', { name: 'Billet sur mon téléphone ou imprimé' })).toBeChecked();
});
