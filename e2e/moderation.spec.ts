// Modération : un membre signale, le modérateur retire le contenu.
import { expect, test } from '@playwright/test';
import { publishPost, reset, supporter } from './helpers';

test('signalement traité par un modérateur du club', async ({ browser, request }) => {
  const seed = await reset(request);
  const auteur = await supporter(browser, seed, 'auteur@e2e.test');
  const temoin = await supporter(browser, seed, 'temoin@e2e.test');
  const modo = await supporter(browser, seed, 'modo@e2e.test');
  await request.post('/api/test/moderator', { data: { email: 'modo@e2e.test', clubId: seed.homeClubId } });

  await publishPost(auteur, 'Message insultant envers l’arbitre');

  await temoin.reload();
  const post = temoin.getByRole('article').filter({ hasText: 'Message insultant envers l’arbitre' });
  await post.getByRole('button', { name: 'Signaler' }).click();
  await post.getByLabel(/Pourquoi/).fill('Insultes');
  await post.getByRole('button', { name: 'Signaler' }).click();
  await expect(post.getByText('Signalé, merci')).toBeVisible();

  await modo.reload();
  await modo.getByRole('button', { name: 'Ouvrir le profil' }).click();
  await modo.getByRole('button', { name: 'Signalements du club' }).click();
  // La file s'affiche dans le panneau du profil, par-dessus le fil (où le post est encore visible).
  const item = modo.getByRole('dialog', { name: 'Profil' }).getByRole('article').filter({ hasText: 'Message insultant envers l’arbitre' });
  await expect(item).toContainText('Insultes');
  await item.getByRole('button', { name: 'Retirer' }).click();
  await expect(modo.getByText('Aucun signalement en attente.')).toBeVisible();

  await auteur.reload();
  await expect(auteur.getByText('Message insultant envers l’arbitre')).toHaveCount(0);
});

test('club sans modérateur : l’appel « Devenir modérateur » ouvre le profil sur la vérification', async ({ browser, request }) => {
  const seed = await reset(request);
  const fan = await supporter(browser, seed, 'volontaire@e2e.test');
  await expect(fan.getByText(/n’a pas encore de modérateur/)).toBeVisible();
  await fan.getByRole('button', { name: 'Devenir modérateur' }).click();
  const profile = fan.getByRole('dialog', { name: 'Profil' });
  await expect(profile.getByText('Devenir modérateur du club')).toBeInViewport();
});
