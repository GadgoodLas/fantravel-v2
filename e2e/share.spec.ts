// Liens partagés : un nouveau venu arrive directement sur le bon club ou le bon déplacement.
import { expect, test } from '@playwright/test';
import { CONTEXT, HOME_CLUB, reset } from './helpers';

test('lien d’invitation d’un club : on arrive sur la page du club, sans étape', async ({ page, request }) => {
  const seed = await reset(request);
  await page.goto(`/c/${seed.homeClubId}?src=e2e`);
  await expect(page.getByRole('heading', { name: HOME_CLUB })).toBeVisible();
  await expect(page).toHaveURL(/\/$/); // adresse nettoyée
});

test('lien de campagne (?tab=match) : le nouveau venu arrive sur l’onglet Match du club', async ({ page, request }) => {
  const seed = await reset(request);
  await page.goto(`/c/${seed.homeClubId}?src=ca-e2e&tab=match`);
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Match', exact: true })).toHaveAttribute('aria-current', 'page');
  // Le match et l'invitation à se connecter sont là sans aucun clic ; pas d'écran d'onboarding.
  await expect(page.getByText('Sporting Exemple').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
});

test('« match vu » : compté une fois par visite, avec sa source', async ({ page, request }) => {
  const seed = await reset(request);
  const seen: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/api/v/match')) seen.push(r.postData() ?? '');
  });
  await page.goto(`/c/${seed.homeClubId}?src=ca-e2e&tab=match`);
  await expect.poll(() => seen).toEqual(['{"src":"ca-e2e"}']);
  await page.reload();
  await page.getByRole('navigation').getByRole('button', { name: 'Déplacement' }).click();
  await expect(page.getByText('Olympique Test').first()).toBeVisible();
  expect(seen).toHaveLength(1);
});

test('arrêté en plein onboarding : un lien de campagne ouvre quand même le match, sans changer de club', async ({ page, request }) => {
  const seed = await reset(request);
  await page.goto('/');
  await page.evaluate((id) => {
    localStorage.setItem('ft.clubId', JSON.stringify(id));
    localStorage.setItem('ft.onboarding', JSON.stringify('account'));
  }, seed.awayClubId);
  await page.goto(`/c/${seed.homeClubId}?src=ca-e2e&tab=match`);
  await expect(page.getByRole('banner').getByText('Sporting Exemple')).toBeVisible();
});

test('lien de connexion ouvert dans un autre navigateur : directement connecté, sur le match', async ({ page, request }) => {
  const seed = await reset(request);
  const origin = 'http://localhost:3100';
  await page.request.post('/api/auth/sign-in/magic-link', {
    data: { email: 'ailleurs@e2e.test', callbackURL: `${origin}/c/${seed.homeClubId}?tab=match&lang=fr` },
    headers: { origin },
  });
  const { link } = await (await page.request.get('/api/test/magic-link?email=ailleurs@e2e.test')).json();
  await page.goto(link);
  await expect(page.getByRole('button', { name: 'J\'y vais' })).toBeVisible();
});

test('lien de déplacement : aperçu propre au match, puis l’onglet Déplacement', async ({ page, request }) => {
  const seed = await reset(request);
  // Ce que voient WhatsApp, Facebook… en lisant le lien.
  const html = await (await request.get(`/m/${seed.matchId}?c=${seed.awayClubId}`)).text();
  expect(html).toContain('Olympique Test – Sporting Exemple');
  expect(html).toContain('og:image');
  // Personne n'y va encore : pas de chiffre, l'invitation à être parmi les premiers.
  expect(html).toContain('content="Sois parmi les premiers à dire « J’y vais ».');

  // Lien de campagne : l'aperçu du prochain match du club, dans la langue du public visé.
  const campaign = await (await request.get(`/c/${seed.awayClubId}?src=ca-e2e&tab=match&hl=en`)).text();
  expect(campaign).toContain('Olympique Test – Sporting Exemple</title>');
  expect(campaign).toContain('content="Be one of the first to say “I’m going”.');

  await page.goto(`/m/${seed.matchId}?c=${seed.awayClubId}&src=e2e`);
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
  await expect(page.getByRole('heading', { name: /^Uitwedstrijd/ })).toBeVisible();
  await page.getByRole('banner').getByRole('button').click();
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
