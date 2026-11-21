// La politique de contenu (CSP) ne bloque rien de ce que l'app utilise vraiment.
import { expect, test } from '@playwright/test';
import { openTab, reset, supporter } from './helpers';

test('parcours complet sans aucune violation de la politique de contenu', async ({ browser, request }) => {
  const seed = await reset(request);
  const fan = await supporter(browser, seed, 'csp@e2e.test');
  // Écoute posée avant le chargement de la page, pour attraper aussi les blocages au démarrage.
  await fan.addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await fan.reload();

  await openTab(fan, 'Match');
  await fan.getByRole('button', { name: 'J\'y vais' }).click();
  const download = fan.waitForEvent('download');
  await fan.getByRole('button', { name: /Partager en story/ }).click();
  await download;
  await openTab(fan, 'Déplacement');
  await openTab(fan, 'Mon club');

  const violations = await fan.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
  expect(violations).toEqual([]);
});
