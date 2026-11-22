// Liens partagés : un nouveau venu arrive directement sur le bon club ou le bon déplacement.
import { expect, test } from '@playwright/test';
import { CONTEXT, HOME_CLUB, reset } from './helpers';

test('lien d’invitation d’un club : on arrive sur « rejoins les supporters », sans chercher le club', async ({ page, request }) => {
  const seed = await reset(request);
  await page.goto(`/c/${seed.homeClubId}?src=e2e`);
  await expect(page.getByRole('heading', { name: `Rejoins les supporters de ${HOME_CLUB}` })).toBeVisible();
  await expect(page).toHaveURL(/\/$/); // adresse nettoyée
});

test('lien de campagne (?tab=match) : le nouveau venu arrive sur l’onglet Match du club', async ({ page, request }) => {
  const seed = await reset(request);
  await page.goto(`/c/${seed.homeClubId}?src=ca-e2e&tab=match`);
  await page.getByRole('button', { name: 'Plus tard' }).click();
  await page.getByRole('button', { name: /Plus tard|Continuer/ }).click();
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Match', exact: true })).toHaveAttribute('aria-current', 'page');
});

test('lien de déplacement : aperçu propre au match, puis l’onglet Déplacement', async ({ page, request }) => {
  const seed = await reset(request);
  // Ce que voient WhatsApp, Facebook… en lisant le lien.
  const html = await (await request.get(`/m/${seed.matchId}?c=${seed.awayClubId}`)).text();
  expect(html).toContain('Olympique Test – Sporting Exemple');
  expect(html).toContain('og:image');

  await page.goto(`/m/${seed.matchId}?c=${seed.awayClubId}&src=e2e`);
  await page.getByRole('button', { name: 'Plus tard' }).click();
  await page.getByRole('button', { name: /Plus tard|Continuer/ }).click();
  await expect(page.getByRole('heading', { name: /Match à l’extérieur|Déplacement à/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Partager le déplacement/ })).toBeVisible();
});

test('téléphone réglé en néerlandais : l’app et le lien de déplacement en néerlandais', async ({ browser, request }) => {
  const seed = await reset(request);
  const context = await browser.newContext({ ...CONTEXT, locale: 'nl-NL' });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Van welke club ben jij supporter?' })).toBeVisible();

  await page.goto(`/m/${seed.matchId}?c=${seed.awayClubId}&src=e2e`);
  await expect(page.getByRole('heading', { name: 'Sluit je aan bij de supporters van Sporting Exemple' })).toBeVisible();
  await expect(page.getByLabel('Ontvang een inloglink per e-mail')).toBeVisible();
  await context.close();
});

test('téléphone réglé en bulgare : l’app en bulgare', async ({ browser, request }) => {
  await reset(request);
  const context = await browser.newContext({ ...CONTEXT, locale: 'bg-BG' });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'На кой клуб си фен?' })).toBeVisible();
  await context.close();
});

test('téléphone réglé en arabe : l’app en arabe, de droite à gauche', async ({ browser, request }) => {
  await reset(request);
  const context = await browser.newContext({ ...CONTEXT, locale: 'ar-TN' });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'أيّ نادٍ تشجّع؟' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await context.close();
});
