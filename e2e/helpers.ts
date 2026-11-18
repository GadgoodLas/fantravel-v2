// Outils communs aux tests de bout en bout.
import { devices, expect, type APIRequestContext, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';

export const BASE_URL = 'http://localhost:3100';

// Les contextes créés à la main n'héritent pas des réglages de playwright.config.ts : on les répète.
export const CONTEXT: BrowserContextOptions = {
  ...devices['Pixel 7'],
  baseURL: BASE_URL,
  locale: 'fr-FR',
  timezoneId: 'Europe/Paris',
  serviceWorkers: 'block',
};

export interface Seed {
  homeClubId: string;
  awayClubId: string;
  matchId: string;
}

export const HOME_CLUB = 'Olympique Test';
export const AWAY_CLUB = 'Sporting Exemple';

// Base vide, deux clubs et un match dans deux jours.
export async function reset(request: APIRequestContext): Promise<Seed> {
  const res = await request.post('/api/test/reset');
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as Seed;
}

// Connexion par lien magique, comme un vrai supporter : demande du lien, puis ouverture du lien reçu.
export async function signIn(page: Page, email: string): Promise<void> {
  const origin = BASE_URL;
  const asked = await page.request.post('/api/auth/sign-in/magic-link', {
    data: { email, callbackURL: origin },
    headers: { origin },
  });
  expect(asked.ok()).toBeTruthy();
  const { link } = (await (await page.request.get(`/api/test/magic-link?email=${encodeURIComponent(email)}`)).json()) as { link: string };
  await page.goto(link);
}

// Onboarding déjà fait, club choisi : on arrive directement sur l'app.
export async function presetClub(page: Page, clubId: string): Promise<void> {
  await page.addInitScript((id) => {
    window.localStorage.setItem('ft.clubId', JSON.stringify(id));
    window.localStorage.setItem('ft.onboarding', JSON.stringify('done'));
    window.localStorage.setItem('ft.locale', JSON.stringify('fr'));
  }, clubId);
}

// Un supporter connecté, membre du club, sur l'onglet « Mon club ».
export async function supporter(browser: Browser, seed: Seed, email: string, clubId = seed.homeClubId): Promise<Page> {
  const context = await browser.newContext(CONTEXT);
  const page = await context.newPage();
  await presetClub(page, clubId);
  await page.goto('/');
  await signIn(page, email);
  await expect(page.getByText('Connecte-toi pour poster, réagir et commenter.')).toHaveCount(0);
  // Le club choisi est enregistré sur le compte juste après la connexion : on attend l'adhésion,
  // puis on recharge pour partir d'un état stable (fil et salon chargés en tant que membre).
  await expect
    .poll(async () => ((await (await page.request.get('/api/me')).json()) as { clubs: { id: string }[] }).clubs.map((c) => c.id))
    .toContain(clubId);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Ouvrir le profil' })).toBeVisible();
  return page;
}

export async function openTab(page: Page, name: 'Mon club' | 'Match' | 'Déplacement'): Promise<void> {
  await page.getByRole('navigation').getByRole('button', { name }).click();
}

export async function publishPost(page: Page, text: string): Promise<void> {
  await page.getByRole('button', { name: /Poster/ }).click();
  await page.getByRole('dialog', { name: 'Nouveau post' }).getByRole('textbox').fill(text);
  await page.getByRole('button', { name: 'Publier' }).click();
  await expect(page.getByText(text)).toBeVisible();
}
