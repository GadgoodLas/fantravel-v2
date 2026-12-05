import { securityHeaders } from './middleware/securityHeaders';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { toNodeHandler } from 'better-auth/node';
import { sql } from 'drizzle-orm';
import { auth } from './auth';
import { db } from './db/client';
import { isEmailConfigured } from './services/email';
import { isStorageConfigured } from './services/storage';
import { pushPublicKey } from './services/push';
import { clubsRouter } from './routes/clubs';
import { meRouter } from './routes/me';
import { clubPostsRouter, postsRouter } from './routes/posts';
import { matchesRouter } from './routes/matches';
import { clubModerationRouter, reportsRouter } from './routes/moderation';
import { adminRouter, clubVerificationRouter } from './routes/verification';
import { testHooksEnabled, testHooksRouter } from './routes/testHooks';
import { feedbackRouter } from './routes/feedback';
import { guestClaimsRouter } from './routes/guestClaims';
import { visitRouter } from './routes/stats';
import { defaultMeta, renderShell, shareRouter } from './routes/share';

// L'app Express sans `listen`, pour pouvoir la tester avec supertest.
export function createApp() {
  const app = express();
  // En ligne, l'app est derrière le proxy HTTPS de l'hébergeur : nécessaire pour les cookies sécurisés.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeaders());

  // Adresse officielle (CANONICAL_URL, ex. https://fantravel.app) : toute autre adresse du même
  // serveur (fantravel.onrender.com) y redirige, pour une seule adresse, une seule session.
  const canonical = process.env.CANONICAL_URL ? new URL(process.env.CANONICAL_URL) : null;
  if (canonical) {
    app.use((req, res, next) => {
      if (req.hostname === canonical.hostname || req.path === '/api/health') return next();
      res.redirect(301, `${canonical.origin}${req.originalUrl}`);
    });
  }

  // Better Auth doit passer AVANT express.json() : il lit le corps des requêtes lui-même.
  app.all('/api/auth/{*any}', toNodeHandler(auth));

  app.use(express.json());

  app.get('/api/health', async (_req, res) => {
    await db.execute(sql`select 1`);
    res.json({ ok: true });
  });

  // Moyens de connexion disponibles, pour que l'app n'affiche que ceux qui marchent.
  app.get('/api/config', (_req, res) => {
    res.json({
      auth: { google: true, magicLink: isEmailConfigured() },
      uploads: { images: isStorageConfigured() },
      push: { publicKey: pushPublicKey() },
    });
  });

  app.use('/api/clubs/:clubId/posts', clubPostsRouter);
  app.use('/api/clubs/:clubId/verification', clubVerificationRouter);
  app.use('/api/clubs/:clubId', clubModerationRouter);
  app.use('/api/clubs', clubsRouter);
  app.use('/api/posts', postsRouter);
  app.use('/api/matches', matchesRouter);
  app.use('/api/me', meRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/feedback', feedbackRouter);
  app.use('/api/v', visitRouter);
  app.use('/api/guest-claims', guestClaimsRouter);
  if (testHooksEnabled()) app.use('/api/test', testHooksRouter);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Introuvable.' });
  });

  // En production, le même serveur sert l'app compilée (dist/) : une seule adresse pour tout.
  const dist = resolve(process.env.STATIC_DIR ?? 'dist');
  // SERVE_STATIC=1 : même chose hors production (tests de bout en bout sur l'app compilée).
  if ((process.env.NODE_ENV === 'production' || process.env.SERVE_STATIC === '1') && existsSync(dist)) {
    app.use(
      express.static(dist, {
        index: false,
        setHeaders(res, filePath) {
          // Fichiers à nom versionné : en cache pour toujours. Le reste (index, service worker) : revalidé.
          res.setHeader('Cache-Control', /[\\/]assets[\\/]/.test(filePath) ? 'public, max-age=31536000, immutable' : 'no-cache');
        },
      }),
    );
    // Liens partagés (/m/… un match, /c/… un club) : l'app avec un aperçu propre au lien.
    app.use(shareRouter(dist));
    // Toute autre page : l'app (le routage se fait côté navigateur), avec l'aperçu par défaut.
    app.get('/{*any}', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.type('html').send(renderShell(dist, defaultMeta(req.path)));
    });
  }

  // Erreurs : un message lisible côté app, le détail dans la console serveur.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err);
    res.status(500).json({ error: 'Erreur serveur.' });
  });

  return app;
}
