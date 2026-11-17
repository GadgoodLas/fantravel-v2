import { createAuthClient } from 'better-auth/react';

// Même origine que l'app : Vite redirige /api vers le serveur (voir vite.config.ts).
export const authClient = createAuthClient({ baseURL: window.location.origin });

export function signInWithGoogle() {
  return authClient.signIn.social({ provider: 'google', callbackURL: window.location.origin });
}
