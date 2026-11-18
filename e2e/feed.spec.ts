// Le fil du club : publier, réagir, commenter, entre deux supporters.
import { expect, test } from '@playwright/test';
import { publishPost, reset, supporter } from './helpers';

test('un supporter publie, un autre réagit et commente', async ({ browser, request }) => {
  const seed = await reset(request);
  const alice = await supporter(browser, seed, 'alice@e2e.test');
  const bruno = await supporter(browser, seed, 'bruno@e2e.test');

  await publishPost(alice, 'Allez l’OT ! Qui monte en bus ?');

  await bruno.reload();
  const post = bruno.getByRole('article').filter({ hasText: 'Allez l’OT ! Qui monte en bus ?' });
  await expect(post).toBeVisible();
  await post.getByRole('button', { name: 'Réagir avec un ballon' }).click();
  await expect(post.getByRole('button', { name: 'Réagir avec un ballon' })).toContainText('1');

  await post.getByRole('button', { name: 'Commenter' }).click();
  await post.getByPlaceholder('Ton commentaire…').fill('Moi, départ 14 h !');
  await post.getByRole('button', { name: 'Envoyer' }).click();
  await expect(post.getByText('Moi, départ 14 h !')).toBeVisible();

  await alice.reload();
  const own = alice.getByRole('article').filter({ hasText: 'Allez l’OT ! Qui monte en bus ?' });
  await expect(own.getByRole('button', { name: '1 commentaire' })).toBeVisible();
  // Son propre post se supprime, celui des autres se signale.
  await expect(own.getByRole('button', { name: 'Supprimer' })).toBeVisible();
  await expect(post.getByRole('button', { name: 'Signaler' })).toBeVisible();
});
