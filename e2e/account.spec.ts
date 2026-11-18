// Mes données : suppression définitive du compte et de ce qu'il a publié.
import { expect, test } from '@playwright/test';
import { publishPost, reset, supporter } from './helpers';

test('supprimer son compte efface ses posts et déconnecte', async ({ browser, request }) => {
  const seed = await reset(request);
  const partant = await supporter(browser, seed, 'partant@e2e.test');
  const reste = await supporter(browser, seed, 'reste@e2e.test');
  await publishPost(partant, 'Mon dernier post avant de partir');

  await partant.getByRole('button', { name: 'Ouvrir le profil' }).click();
  await partant.getByRole('button', { name: 'Supprimer mon compte' }).click();
  const confirm = partant.getByRole('button', { name: 'Supprimer définitivement' });
  await expect(confirm).toBeDisabled();
  await partant.getByRole('textbox', { name: 'Supprimer mon compte' }).fill('SUPPRIMER');
  await confirm.click();

  // De retour en visiteur.
  await expect(partant.getByText('Connecte-toi pour poster, réagir et commenter.')).toBeVisible();

  await reste.reload();
  await expect(reste.getByText('Mon dernier post avant de partir')).toHaveCount(0);
});
