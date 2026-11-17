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

export function sendMagicLink(email: string) {
  return authClient.signIn.magicLink({ email, callbackURL: window.location.origin });
}
