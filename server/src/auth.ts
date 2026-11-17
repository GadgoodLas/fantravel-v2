// Connexion FanTravel : Better Auth, Google uniquement à ce stade.
// Le lien magique par email s'ajoutera ici quand la clé Resend sera prête.
// Aucune connexion par mot de passe, aucune connexion « simulée ».
import 'dotenv/config';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { db } from './db/client';
import { account, session, user, verification } from './db/schema';

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} manquant dans .env (voir .env.example).`);
  }
  return value;
}

// Adresse du serveur API : Google y renvoie après connexion (/api/auth/callback/google).
const baseURL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3001';
// Adresse de l'app : seule origine autorisée à appeler l'API de connexion.
export const appURL = process.env.APP_URL ?? 'http://localhost:5173';

// Une adresse de retour est acceptée seulement si elle mène à l'app :
// un chemin relatif (« /club ») ou une URL qui commence par APP_URL.
export function isSafeRedirect(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  if (typeof value !== 'string') return false;
  if (value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\')) return true;
  try {
    return new URL(value).origin === new URL(appURL).origin;
  } catch {
    return false;
  }
}

const REDIRECT_FIELDS = ['callbackURL', 'newUserCallbackURL', 'errorCallbackURL', 'redirectTo'] as const;

export const auth = betterAuth({
  // Garde explicite, active en test comme en production (Better Auth peut
  // désactiver sa propre vérification d'origine en mode test).
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      const body = (ctx.body ?? {}) as Record<string, unknown>;
      const query = (ctx.query ?? {}) as Record<string, unknown>;
      for (const field of REDIRECT_FIELDS) {
        if (!isSafeRedirect(body[field]) || !isSafeRedirect(query[field])) {
          throw new APIError('FORBIDDEN', { message: 'Adresse de retour non autorisée.' });
        }
      }
    }),
  },
  baseURL,
  secret: required('BETTER_AUTH_SECRET'),
  trustedOrigins: [appURL],
  telemetry: { enabled: false },
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema: { user, session, account, verification },
  }),
  emailAndPassword: { enabled: false },
  socialProviders: {
    google: {
      clientId: required('GOOGLE_CLIENT_ID'),
      clientSecret: required('GOOGLE_CLIENT_SECRET'),
    },
  },
  user: {
    additionalFields: {
      homeCity: { type: 'string', required: false, input: true },
      locale: { type: 'string', required: false, defaultValue: 'fr', input: true },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 jours : on reste connecté entre deux matchs
    updateAge: 60 * 60 * 24, // prolongée au plus une fois par jour
  },
});

export type AuthSession = typeof auth.$Infer.Session;
