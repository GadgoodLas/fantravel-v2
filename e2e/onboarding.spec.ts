// Premier lancement : choisir son club, se connecter par lien magique, arriver sur l'app.
import { expect, test } from '@playwright/test';
import { AWAY_CLUB, CONTEXT, HOME_CLUB, reset } from './helpers';

test.beforeEach(async ({ request }) => {
  await reset(request);
});

test('nouveau supporter : club, compte par lien email, puis l’app', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Quel est ton club ?' })).toBeVisible();

  await page.getByRole('searchbox', { name: 'Rechercher un club' }).fill('Olympique');
  await page.getByRole('button', { name: HOME_CLUB }).click();

  // Étape compte : lien de connexion par email.
  await expect(page.getByRole('heading', { name: `Rejoins les supporters de ${HOME_CLUB}` })).toBeVisible();
  await page.getByLabel('Recevoir un lien par email').fill('nouveau@e2e.test');
  await page.getByRole('button', { name: 'Envoyer le lien' }).click();
  await expect(page.getByText('Lien envoyé à nouveau@e2e.test')).toBeVisible();

  const { link } = await (await page.request.get('/api/test/magic-link?email=nouveau@e2e.test')).json();
  await page.goto(link);

  // Connecté : étape notifications, qu'on remet à plus tard.
  await expect(page.getByRole('heading', { name: 'Ne rate pas le rendez-vous' })).toBeVisible();
  await page.getByRole('button', { name: /Plus tard|Continuer/ }).click();

  // L'app s'ouvre sur le match du club (le lien de connexion ramène au même club, onglet Match).
  await expect(page.getByRole('banner').getByText(HOME_CLUB)).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Match', exact: true })).toHaveAttribute('aria-current', 'page');
  // Onglet club : fil vide, bouton pour poster.
  await page.getByRole('navigation').getByRole('button', { name: 'Mon club', exact: true }).click();
  await expect(page.getByText(AWAY_CLUB).first()).toBeVisible();
  await expect(page.getByText('Aucun post pour l’instant. Lance la discussion !')).toBeVisible();
  await expect(page.getByRole('button', { name: /Poster/ })).toBeVisible();
});

test('visiteur sans compte : il lit le fil mais ne peut pas poster', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('searchbox', { name: 'Rechercher un club' }).fill('Sporting');
  await page.getByRole('button', { name: AWAY_CLUB }).click();
  await page.getByRole('button', { name: 'Plus tard' }).click();
  await page.getByRole('button', { name: /Plus tard|Continuer/ }).click();

  await expect(page.getByRole('banner').getByText(AWAY_CLUB)).toBeVisible();
  await expect(page.getByText('Connecte-toi pour poster, réagir et commenter.')).toBeVisible();
  // « Poster » invite à se connecter au lieu d'ouvrir l'éditeur.
  await page.getByRole('button', { name: /Poster/ }).click();
  await expect(page.getByRole('dialog', { name: 'Profil' }).getByText('Connecte-toi pour participer')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Nouveau post' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Fermer' }).click();

  // Le salon du match est réservé aux membres.
  await page.getByRole('navigation').getByRole('button', { name: 'Match' }).click();
  await expect(page.getByText(/réservés aux supporters de Sporting Exemple/)).toBeVisible();
});

test('pages légales accessibles depuis la connexion', async ({ page }) => {
  await page.goto('/confidentialite.html');
  await expect(page.getByRole('heading', { name: 'Politique de confidentialité' })).toBeVisible();
  await expect(page.getByText('Mohamed Lasram').first()).toBeVisible();
  await page.goto('/conditions.html');
  await expect(page.getByRole('heading', { name: 'Conditions d\'utilisation' })).toBeVisible();
  await page.getByRole('link', { name: 'charte des modérateurs' }).click();
  await expect(page.getByRole('heading', { name: 'Charte des modérateurs' })).toBeVisible();
});

test('donner son avis depuis le profil, même sans compte', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('searchbox', { name: 'Rechercher un club' }).fill('Olympique');
  await page.getByRole('button', { name: HOME_CLUB }).click();
  await page.getByRole('button', { name: 'Plus tard' }).click();
  await page.getByRole('button', { name: /Plus tard|Continuer/ }).click();

  await page.getByRole('button', { name: 'Ouvrir le profil' }).click();
  await page.getByRole('button', { name: /Donner mon avis/ }).click();
  await page.getByLabel(/Un bug, une idée/).fill('Le salon est super, mais il manque des photos.');
  // « Envoyer » exactement : sans compte, le profil affiche aussi « Envoyer le lien » (connexion).
  await page.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(page.getByText(/Ton avis est bien arrivé/)).toBeVisible();
});

test('dans l’appli Facebook : pas de bouton Google, l’email est proposé', async ({ browser }) => {
  const context = await browser.newContext({
    ...CONTEXT,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148 [FBAN/FBIOS;FBAV/450.0.0]',
  });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('searchbox', { name: 'Rechercher un club' }).fill('Olympique');
  await page.getByRole('button', { name: HOME_CLUB }).click();
  await expect(page.getByText(/la connexion Google n’y marche pas/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continuer avec Google' })).toBeHidden();
  await expect(page.getByLabel('Recevoir un lien par email')).toBeVisible();
  await context.close();
});
