import type { NextFunction, Request, Response } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { auth, type AuthSession } from '../auth';

// Ajoute `res.locals.session` (utilisateur + session) ou répond 401.
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const current = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!current) {
    res.status(401).json({ error: 'Connexion requise.' });
    return;
  }
  res.locals.session = current;
  next();
}

export function currentSession(res: Response): AuthSession {
  return res.locals.session as AuthSession;
}

// Session si l'utilisateur est connecté, sinon null (pour les lectures publiques).
export async function optionalSession(req: Request): Promise<AuthSession | null> {
  return auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
}
