// Connexion FanTravel : Better Auth avec Google et lien magique par email (Resend).
// Aucune connexion par mot de passe, aucune connexion « simulée ».
import 'dotenv/config';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { magicLink } from 'better-auth/plugins';
import { db } from './db/client';
import { account, session, user, verification } from './db/schema';
import { isEmailConfigured, magicLinkEmail, sendEmail } from './services/email';

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} manquant dans .env (voir .env.example).`);
  }
  return value;
}

// Adresse du serveur API : Google y renvoie après connexion (/api/auth/callback/google).
// Sur Render, RENDER_EXTERNAL_URL (l'adresse publique du service) sert pour les deux si rien n'est précisé.
const baseURL = process.env.BETTER_AUTH_URL ?? process.env.RENDER_EXTERNAL_URL ?? 'http://localhost:3001';
// Adresse de l'app : seule origine autorisée à appeler l'API de connexion.
export const appURL = process.env.APP_URL ?? process.env.RENDER_EXTERNAL_URL ?? 'http://localhost:5173';
// En développement, la version compilée (`npm run preview`, pour tester le hors-ligne) tourne sur le port 4173.
export const appOrigins = [
  new URL(appURL).origin,
  ...(process.env.NODE_ENV === 'production' ? [] : ['http://localhost:4173']),
];

// Une adresse de retour est acceptée seulement si elle mène à l'app :
// un chemin relatif (« /club ») ou une URL qui commence par APP_URL.
export function isSafeRedirect(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  if (typeof value !== 'string') return false;
  if (value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\')) return true;
  try {
    return appOrigins.includes(new URL(value).origin);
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
  trustedOrigins: appOrigins,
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
  // Lien magique : actif seulement si RESEND_API_KEY est renseignée.
  plugins: isEmailConfigured()
    ? [
        magicLink({
          expiresIn: 60 * 10, // 10 minutes
          sendMagicLink: async ({ email, url }) => {
            await sendEmail({ to: email, ...magicLinkEmail(url) });
          },
        }),
      ]
    : [],
  // Derrière le proxy de Render (et son CDN), l'adresse du visiteur arrive dans ces en-têtes :
  // sans eux, la limite de tentatives de connexion serait commune à tout le monde.
  advanced: {
    ipAddress: { ipAddressHeaders: ['cf-connecting-ip', 'x-forwarded-for'] },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 jours : on reste connecté entre deux matchs
    updateAge: 60 * 60 * 24, // prolongée au plus une fois par jour
  },
});

export type AuthSession = typeof auth.$Infer.Session;
