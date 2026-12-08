// « 23 supporters y vont » (S4) : le nombre se voit sans compte et sans défiler sur un petit téléphone,
// sur l'onglet Match, l'onglet Mon club et l'écran de connexion ; sous 3, pas de chiffre.
import { randomBytes } from 'node:crypto';
import { devices, expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { HOME_CLUB, reset, type Seed } from './helpers';

// Petit téléphone : 320 × 568 (iPhone SE de première génération).
test.use({ ...devices['iPhone SE'], defaultBrowserType: 'chromium' });

async function guestsGoing(request: APIRequestContext, seed: Seed, names: string[]) {
  for (const firstName of names) {
    const res = await request.put(`/api/matches/${seed.matchId}/guest-attendance`, {
      headers: { 'X-Guest-Token': randomBytes(32).toString('hex') },
      data: { clubId: seed.homeClubId, firstName },
    });
    expect(res.ok()).toBeTruthy();
  }
}

// Entièrement dans l'écran, sans défiler (la barre d'onglets du bas ne doit pas le cacher).
async function onScreen(page: Page, text: string | RegExp) {
  const el = page.getByText(text);
  await expect(el).toBeInViewport({ ratio: 1 });
  const box = (await el.boundingBox())!;
  const nav = await page.getByRole('navigation').boundingBox();
  if (nav) expect(box.y + box.height).toBeLessThanOrEqual(nav.y);
  return box;
}

test('3 supporters : le nombre au-dessus de « J’y vais », sur Mon club et à la connexion', async ({ page, request }) => {
  const seed = await reset(request);
  await guestsGoing(request, seed, ['Momo', 'Lina', 'Karim']);

  await page.goto(`/c/${seed.homeClubId}?src=ca-e2e&tab=match`);
  const count = await onScreen(page, '3 supporters y vont');
  const going = page.getByRole('button', { name: 'J\'y vais' });
  await expect(going).toBeInViewport({ ratio: 1 });
  expect(count.y).toBeLessThan((await going.boundingBox())!.y);

  // Onglet Mon club : juste sous le nom du club, et il ouvre le match.
  await page.getByRole('navigation').getByRole('button', { name: 'Mon club', exact: true }).click();
  await onScreen(page, '3 supporters y vont');
  await page.getByTestId('going-count').click();
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Match', exact: true })).toHaveAttribute('aria-current', 'page');

  // Connexion (profil) : le nombre avant les moyens de connexion.
  await page.getByRole('button', { name: 'Ouvrir le profil' }).click();
  await expect(page.getByRole('dialog').getByText('3 supporters y vont')).toBeInViewport({ ratio: 1 });

  // Un 4e qui dit « J'y vais » ici : le nombre suit, sur les deux onglets.
  await page.goto(`/c/${seed.homeClubId}?tab=match`);
  await page.getByRole('button', { name: 'J\'y vais' }).click();
  await page.getByLabel('Ton prénom').fill('Sami');
  await page.getByRole('button', { name: 'J\'y vais' }).click();
  await expect(page.getByText('4 supporters y vont')).toBeVisible();
  await page.getByRole('navigation').getByRole('button', { name: 'Mon club', exact: true }).click();
  await expect(page.getByText('4 supporters y vont')).toBeVisible();
});

test('moins de 3 : aucun chiffre, « Sois parmi les premiers »', async ({ page, request }) => {
  const seed = await reset(request);
  await guestsGoing(request, seed, ['Momo', 'Lina']);
  await page.goto(`/c/${seed.homeClubId}?tab=match`);
  await onScreen(page, 'Sois parmi les premiers à dire « J’y vais »');
  await expect(page.getByText(/2 supporters/)).toHaveCount(0);
});

test('écran de connexion du premier lancement : le nombre du prochain match', async ({ page, request }) => {
  const seed = await reset(request);
  await guestsGoing(request, seed, ['Momo', 'Lina', 'Karim', 'Sami', 'Nour']);
  await page.goto('/');
  await page.getByRole('searchbox', { name: 'Rechercher un club' }).fill('Olympique');
  await page.getByRole('button', { name: HOME_CLUB }).click();
  await expect(page.getByRole('heading', { name: `Rejoins les supporters de ${HOME_CLUB}` })).toBeVisible();
  await expect(page.getByText('5 supporters y vont')).toBeInViewport({ ratio: 1 });
});

test('arabe : bonne forme du pluriel, de droite à gauche', async ({ page, request }) => {
  const seed = await reset(request);
  await guestsGoing(request, seed, ['Momo', 'Lina', 'Karim']);
  await page.addInitScript(() => window.localStorage.setItem('ft.locale', JSON.stringify('ar')));
  await page.goto(`/c/${seed.homeClubId}?tab=match`);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await onScreen(page, 'سيذهب 3 مشجعين');
});
