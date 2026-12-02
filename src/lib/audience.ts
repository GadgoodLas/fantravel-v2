// Mesure d'audience anonyme : un simple « page vue » envoyé au serveur, sans cookie ni identifiant,
// avec la source de la visite (?src=…) la première fois seulement.
// Rien n'est envoyé si le navigateur demande à ne pas être pisté (Global Privacy Control, Do Not Track).
import { takeMatchSource, takeSource } from './deepLink';

function optedOut(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.globalPrivacyControl === true || navigator.doNotTrack === '1';
}

export function countPageView(): void {
  const src = takeSource();
  if (optedOut()) return;
  fetch('/api/v', {
    method: 'POST',
    keepalive: true,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(src ? { src } : {}),
  }).catch(() => undefined);
}

// Le match s'est affiché pendant une visite venue d'un lien suivi : compté une fois par visite, par source.
export function countMatchView(): void {
  const src = takeMatchSource();
  if (!src || optedOut()) return;
  fetch('/api/v/match', {
    method: 'POST',
    keepalive: true,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ src }),
  }).catch(() => undefined);
}
