// Mesure d'audience anonyme : un simple « page vue » envoyé au serveur, sans cookie ni identifiant.
// Rien n'est envoyé si le navigateur demande à ne pas être pisté (Global Privacy Control, Do Not Track).
function optedOut(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.globalPrivacyControl === true || navigator.doNotTrack === '1';
}

export function countPageView(): void {
  if (optedOut()) return;
  fetch('/api/v', { method: 'POST', keepalive: true, credentials: 'same-origin' }).catch(() => undefined);
}
