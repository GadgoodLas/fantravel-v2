import { createAuthClient } from 'better-auth/react';
import { api } from './api';
import { claimCode, guestTokens } from './lib/guest';
import { followIntent } from './lib/follow';
import { magicLinkClient } from 'better-auth/client/plugins';

// Même origine que l'app : Vite redirige /api vers le serveur (voir vite.config.ts).
export const authClient = createAuthClient({
  baseURL: window.location.origin,
  plugins: [magicLinkClient()],
});

export function signInWithGoogle() {
  return authClient.signIn.social({ provider: 'google', callbackURL: returnURL() });
}

function stored(key: string): string | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) ?? 'null') as unknown;
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

// Adresse de retour après la connexion. Le lien de l'email s'ouvre souvent dans un autre navigateur
// que celui de la visite (appli Facebook → Safari/Chrome) : on y emporte la langue, le club choisi
// et la source de la visite, pour retrouver le même club et compter la recrue au bon endroit.
function returnURL(claim?: string): string {
  const params = new URLSearchParams({ lang: currentLang() });
  const clubId = stored('ft.clubId');
  const src = stored('ft.firstSrc');
  if (src) params.set('src', src);
  if (claim) params.set('claim', claim);
  if (clubId) {
    // « Préviens-moi » touché sans compte : la demande voyage aussi, et on revient sur le déplacement.
    const follow = followIntent();
    if (follow) params.set('follow', follow);
    params.set('tab', follow ? 'trip' : 'match');
    return `${window.location.origin}/c/${clubId}?${params.toString()}`;
  }
  return `${window.location.origin}/?${params.toString()}`;
}

// La langue de l'app voyage dans l'adresse de retour : l'email de connexion est écrit dans cette langue,
// et le lien ouvert sur un autre appareil y garde la même langue.
function currentLang(): string {
  try {
    return JSON.parse(window.localStorage.getItem('ft.locale') ?? '"fr"') as string;
  } catch {
    return 'fr';
  }
}

export async function sendMagicLink(email: string) {
  // « J'y vais » donné sans compte : le lien permettra de le reprendre, même ouvert dans un autre navigateur.
  const tokens = [...guestTokens().values()];
  const claim = tokens.length
    ? await api
        .prepareClaim(tokens, claimCode())
        .then(() => claimCode())
        .catch(() => undefined) // la connexion reste possible sans rattachement
    : undefined;
  return authClient.signIn.magicLink({ email, callbackURL: returnURL(claim) });
}
