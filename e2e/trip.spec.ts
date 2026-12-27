// Fiche du déplacement : remplie par un modérateur visiteur, vue par tous, « Préviens-moi » gardé jusqu'à la connexion.
import { expect, test } from '@playwright/test';
import { AWAY_CLUB, CONTEXT, openTab, presetClub, reset, signIn, supporter } from './helpers';

test('un modérateur visiteur remplit la fiche ; un visiteur sans compte la lit dans l’app et sur la page publique', async ({ browser, request }) => {
  const seed = await reset(request);
  const mod = await supporter(browser, seed, 'mod-visiteur@e2e.test', seed.awayClubId);
  await request.post('/api/test/moderator', { data: { email: 'mod-visiteur@e2e.test', clubId: seed.awayClubId } });
  await mod.reload();
  await openTab(mod, 'Déplacement');
  await mod.getByRole('button', { name: 'Remplir les infos du déplacement' }).click();
  await mod.getByLabel('Le déplacement est…').selectOption('banned');
  await mod.getByLabel(/Lien de la source officielle/).fill('https://www.club.example/awaydays');
  await mod.getByLabel('Nombre de places visiteurs').fill('780');
  await mod.getByLabel('Porte ou entrée visiteurs').fill('Porte Nord');
  await mod.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(mod.getByText('Déplacement interdit aux visiteurs')).toBeVisible();

  const context = await browser.newContext({ ...CONTEXT, viewport: { width: 320, height: 568 } });
  const page = await context.newPage();
  await page.goto(`/deplacement/${seed.matchId}?hl=fr`);
  await expect(page.getByText('Porte Nord')).toBeVisible();
  await page.getByRole('link', { name: 'Voir qui y va et être prévenu' }).click();
  await expect(page.getByRole('heading', { name: 'Infos visiteurs' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Source : club.example' })).toHaveAttribute('href', 'https://www.club.example/awaydays');
  await expect(page.getByRole('button', { name: 'Remplir les infos du déplacement' })).toHaveCount(0);
  // Rien ne dépasse sur un petit téléphone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await openTab(page, 'Match');
  await expect(page.getByText('Déplacement interdit aux visiteurs')).toBeVisible();
  await context.close();
});

test('« Préviens-moi » sans compte : la demande est enregistrée après la connexion, puis peut s’arrêter', async ({ browser, request }) => {
  const seed = await reset(request);
  const context = await browser.newContext(CONTEXT);
  const page = await context.newPage();
  await presetClub(page, seed.awayClubId);
  await page.goto('/');
  await expect(page.getByRole('banner').getByText(AWAY_CLUB)).toBeVisible();
  await openTab(page, 'Déplacement');
  await page.getByRole('button', { name: /Préviens-moi/ }).click();
  await signIn(page, 'suiveur@e2e.test');
  await openTab(page, 'Déplacement');
  await expect(page.getByText(/On te prévient à la prochaine mise à jour/)).toBeVisible();
  await page.getByRole('button', { name: 'Ne plus me prévenir' }).click();
  await expect(page.getByRole('button', { name: /Préviens-moi/ })).toBeVisible();
  await context.close();
});

test('supporter du club qui reçoit : pas de fiche visiteurs', async ({ browser, request }) => {
  const seed = await reset(request);
  const context = await browser.newContext(CONTEXT);
  const page = await context.newPage();
  await presetClub(page, seed.homeClubId);
  await page.goto('/');
  await openTab(page, 'Déplacement');
  await expect(page.getByRole('heading', { name: 'Match à domicile' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Infos visiteurs' })).toHaveCount(0);
  await context.close();
});

test('« Préviens-moi », puis lien de connexion ouvert dans un autre navigateur : la demande suit', async ({ browser, request }) => {
  const seed = await reset(request);
  const facebook = await browser.newContext(CONTEXT);
  const page = await facebook.newPage();
  await presetClub(page, seed.awayClubId);
  await page.goto('/');
  await openTab(page, 'Déplacement');
  await page.getByRole('button', { name: /Préviens-moi/ }).click();
  await page.getByRole('dialog').locator('#login-email').fill('safari@e2e.test');
  await page.getByRole('dialog').locator('form:has(#login-email) button[type=submit]').click();
  await expect(page.locator('#login-email')).toHaveCount(0);
  const { link } = (await (await request.get('/api/test/magic-link?email=safari@e2e.test')).json()) as { link: string };

  const safari = await browser.newContext(CONTEXT);
  const other = await safari.newPage();
  await other.goto(link);
  await expect(other.getByText(/On te prévient à la prochaine mise à jour/)).toBeVisible();
  await facebook.close();
  await safari.close();
});
