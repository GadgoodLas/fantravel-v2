// « J'y vais » sans compte : un prénom, puis retrouvé, vu des membres, annulé ou retiré.
import { expect, test, type Page } from '@playwright/test';
import { CONTEXT, openTab, reset, supporter } from './helpers';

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
  // Seul à y aller : pas de chiffre, mais « parmi les premiers » (S4).
  await expect(page.getByText('Tu fais partie des premiers à y aller')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Momo · Tu y vas ✓')).toBeVisible();
  await expect(page.getByText(/Crée ton compte pour voir le point de rendez-vous/)).toBeVisible();
  // Toujours ni présents, ni salon pour un invité.
  await expect(page.getByText(/^Présents/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Envoyer', exact: true })).toHaveCount(0);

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
  await expect(page.getByText('Sois parmi les premiers à dire « J’y vais »')).toBeVisible();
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

// Demande le lien de connexion depuis l'app, comme un vrai visiteur, et renvoie l'adresse reçue par email.
async function askLink(page: Page, email: string): Promise<string> {
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await page.getByLabel('Recevoir un lien par email').fill(email);
  await page.getByRole('button', { name: 'Envoyer le lien' }).click();
  await expect(page.getByText(`Lien envoyé à ${email}`)).toBeVisible();
  return (await (await page.request.get(`/api/test/magic-link?email=${email}`)).json()).link;
}

async function sayGoing(page: Page, clubId: string) {
  await page.goto(`/c/${clubId}?src=ca-e2e&tab=match`);
  await page.getByRole('button', { name: 'J\'y vais' }).click();
  await page.getByLabel('Ton prénom').fill('Momo');
  await page.getByRole('button', { name: 'J\'y vais' }).click();
  await expect(page.getByText('Momo · Tu y vas ✓')).toBeVisible();
}

test('invité puis compte, même navigateur : son « J’y vais » le suit sans clic', async ({ page, request }) => {
  const seed = await reset(request);
  await sayGoing(page, seed.homeClubId);
  await page.goto(await askLink(page, 'meme@e2e.test'));
  await expect(page.getByRole('button', { name: 'Tu y vas ✓' })).toBeVisible();
  // Compté une seule fois : sous 3, l'app n'affiche pas le chiffre (S4), on le lit dans l'API.
  await expect(page.getByText('Tu fais partie des premiers à y aller')).toBeVisible();
  await expect.poll(async () => ((await (await request.get(`/api/clubs/${seed.homeClubId}/next-match`)).json()) as { goingCount: number }).goingCount).toBe(1);
  await expect(page.getByText('Présents (1)')).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ft.guest.')))).toEqual([]);
});

test('invité dans Facebook, email ouvert ailleurs : retrouvé, compté une fois, code retiré de l’adresse', async ({ browser, request }) => {
  const seed = await reset(request);
  const facebook = await browser.newContext({ ...CONTEXT, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148 [FBAN/FBIOS;FBAV/450.0.0]' });
  const inApp = await facebook.newPage();
  await sayGoing(inApp, seed.homeClubId);
  const link = await askLink(inApp, 'ailleurs@e2e.test');

  const safari = await browser.newContext(CONTEXT);
  const page = await safari.newPage();
  await page.goto(link);
  await expect(page.getByRole('button', { name: 'Tu y vas ✓' })).toBeVisible();
  // Compté une seule fois : sous 3, l'app n'affiche pas le chiffre (S4), on le lit dans l'API.
  await expect(page.getByText('Tu fais partie des premiers à y aller')).toBeVisible();
  await expect.poll(async () => ((await (await request.get(`/api/clubs/${seed.homeClubId}/next-match`)).json()) as { goingCount: number }).goingCount).toBe(1);
  await expect(page).toHaveURL(/\/$/);

  // De retour dans Facebook : il n'est pas compté deux fois.
  await inApp.reload();
  await expect(inApp.getByText('Ta présence est sur ton compte : connecte-toi pour la voir.')).toBeVisible();
  await expect(inApp.getByRole('button', { name: 'J\'y vais' })).toHaveCount(0);
  await facebook.close();
  await safari.close();
});
