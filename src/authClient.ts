import { createAuthClient } from 'better-auth/react';
import { magicLinkClient } from 'better-auth/client/plugins';

// Même origine que l'app : Vite redirige /api vers le serveur (voir vite.config.ts).
export const authClient = createAuthClient({
  baseURL: window.location.origin,
  plugins: [magicLinkClient()],
});

export function signInWithGoogle() {
  return authClient.signIn.social({ provider: 'google', callbackURL: window.location.origin });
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

export function sendMagicLink(email: string) {
  return authClient.signIn.magicLink({ email, callbackURL: `${window.location.origin}/?lang=${encodeURIComponent(currentLang())}` });
}
