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

// L'app Express sans `listen`, pour pouvoir la tester avec supertest.
export function createApp() {
  const app = express();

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

  // Erreurs : un message lisible côté app, le détail dans la console serveur.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err);
    res.status(500).json({ error: 'Erreur serveur.' });
  });

  return app;
}
