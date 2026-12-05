import { cleanSource } from '../services/audience';
import { Router } from 'express';
import { and, eq, ne } from 'drizzle-orm';
import { db } from '../db/client';
import { club, clubMember, pushSubscription, user as userTable } from '../db/schema';
import { currentSession, requireAuth } from '../middleware/requireAuth';
import { isUuid } from '../utils/ids';
import { isAdminEmail } from './verification';
import { claimGuests, guestTokenHash, tokenHashes } from '../services/guests';
import { broadcastPresence } from './matches';
import { deleteAccount, exportAccount } from '../services/account';

export const meRouter = Router();

meRouter.use(requireAuth);

const LOCALES = ['fr', 'en', 'nl', 'bg', 'ar'] as const;
type Locale = (typeof LOCALES)[number];

async function loadProfile(userId: string) {
  const [u] = await db
    .select({
      id: userTable.id,
      name: userTable.name,
      email: userTable.email,
      image: userTable.image,
      homeCity: userTable.homeCity,
      locale: userTable.locale,
      source: userTable.source,
    })
    .from(userTable)
    .where(eq(userTable.id, userId))
    .limit(1);

  const clubs = await db
    .select({
      id: club.id,
      name: club.name,
      logoUrl: club.logoUrl,
      role: clubMember.role,
      verifiedUntil: clubMember.verifiedUntil,
      mutedUntil: clubMember.mutedUntil,
    })
    .from(clubMember)
    .innerJoin(club, eq(clubMember.clubId, club.id))
    .where(eq(clubMember.userId, userId));

  return { ...u, isAdmin: isAdminEmail(u?.email), clubs };
}

// GET /api/me — profil minimal + club(s) de l'utilisateur
meRouter.get('/', async (_req, res) => {
  const { user } = currentSession(res);
  res.json(await loadProfile(user.id));
});

// PATCH /api/me — langue et ville
meRouter.patch('/', async (req, res) => {
  const { user } = currentSession(res);
  const body = (req.body ?? {}) as { locale?: unknown; homeCity?: unknown; source?: unknown };
  const changes: { locale?: Locale; homeCity?: string | null; source?: string; updatedAt: Date } = { updatedAt: new Date() };

  if (body.locale !== undefined) {
    if (!LOCALES.includes(body.locale as Locale)) {
      res.status(400).json({ error: 'Langue non prise en charge.' });
      return;
    }
    changes.locale = body.locale as Locale;
  }
  if (body.homeCity !== undefined) {
    if (body.homeCity !== null && (typeof body.homeCity !== 'string' || body.homeCity.length > 80)) {
      res.status(400).json({ error: 'Ville invalide.' });
      return;
    }
    changes.homeCity = typeof body.homeCity === 'string' ? body.homeCity.trim() || null : null;
  }

  // Source de la première visite : enregistrée une seule fois, et seulement pour un compte créé il y a
  // moins de 24 h (un ancien membre qui clique plus tard un lien de campagne ne compte pas comme recrue).
  const source = cleanSource(body.source);
  if (source) {
    const [row] = await db.select({ source: userTable.source, createdAt: userTable.createdAt }).from(userTable).where(eq(userTable.id, user.id));
    if (row && !row.source && Date.now() - row.createdAt.getTime() < 86_400_000) changes.source = source;
  }

  await db.update(userTable).set(changes).where(eq(userTable.id, user.id));
  res.json(await loadProfile(user.id));
});

// PUT /api/me/club — rejoindre son club. En V1, un seul club par supporter :
// rejoindre un nouveau club quitte l'ancien, sauf là où il est modérateur.
meRouter.put('/club', async (req, res) => {
  const { user } = currentSession(res);
  const clubId = (req.body ?? {}).clubId as unknown;
  if (!isUuid(clubId)) {
    res.status(400).json({ error: 'Club invalide.' });
    return;
  }

  const [target] = await db.select({ id: club.id }).from(club).where(eq(club.id, clubId)).limit(1);
  if (!target) {
    res.status(404).json({ error: 'Club introuvable.' });
    return;
  }

  await db.transaction(async (tx) => {
    await tx
      .delete(clubMember)
      .where(and(eq(clubMember.userId, user.id), ne(clubMember.clubId, clubId), eq(clubMember.role, 'fan')));
    await tx.insert(clubMember).values({ userId: user.id, clubId }).onConflictDoNothing();
  });

  res.json(await loadProfile(user.id));
});

// POST /api/me/claim-guest { tokens?, code? } — les « J'y vais » donnés sans compte passent sur ce compte.
meRouter.post('/claim-guest', async (req, res) => {
  const { user } = currentSession(res);
  const input = (req.body ?? {}) as { tokens?: unknown; code?: unknown };
  const { claimed, pending } = await claimGuests(user.id, tokenHashes(input.tokens), guestTokenHash(input.code));
  for (const { matchId, clubId } of claimed) await broadcastPresence(matchId, clubId);
  res.json({ claimed: claimed.map((c) => c.matchId), pending: pending.map((c) => c.matchId) });
});

// POST /api/me/push — enregistre l'abonnement aux notifications de cet appareil.
// Corps : l'objet PushSubscription du navigateur ({ endpoint, keys: { p256dh, auth } }).
meRouter.post('/push', async (req, res) => {
  const { user } = currentSession(res);
  const sub = (req.body ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const endpoint = typeof sub.endpoint === 'string' && sub.endpoint.startsWith('https://') && sub.endpoint.length <= 1000 ? sub.endpoint : null;
  const p256dh = typeof sub.keys?.p256dh === 'string' && sub.keys.p256dh.length <= 200 ? sub.keys.p256dh : null;
  const authKey = typeof sub.keys?.auth === 'string' && sub.keys.auth.length <= 100 ? sub.keys.auth : null;
  if (!endpoint || !p256dh || !authKey) {
    res.status(400).json({ error: 'Abonnement invalide.' });
    return;
  }
  // Un appareil = un abonnement ; s'il change de compte, il suit le compte connecté.
  await db
    .insert(pushSubscription)
    .values({ userId: user.id, endpoint, p256dh, auth: authKey })
    .onConflictDoUpdate({ target: pushSubscription.endpoint, set: { userId: user.id, p256dh, auth: authKey } });
  res.status(204).end();
});

// DELETE /api/me/push { endpoint } — désabonne cet appareil (déconnexion, notifications coupées).
meRouter.delete('/push', async (req, res) => {
  const { user } = currentSession(res);
  const endpoint = (req.body ?? {}).endpoint as unknown;
  if (typeof endpoint !== 'string') {
    res.status(400).json({ error: 'Abonnement invalide.' });
    return;
  }
  await db.delete(pushSubscription).where(and(eq(pushSubscription.userId, user.id), eq(pushSubscription.endpoint, endpoint)));
  res.status(204).end();
});

// GET /api/me/export — toutes mes données, en fichier JSON (droit d'accès et de portabilité).
meRouter.get('/export', async (_req, res) => {
  const { user } = currentSession(res);
  const data = await exportAccount(user.id);
  res.setHeader('Content-Disposition', `attachment; filename="fantravel-mes-donnees-${new Date().toISOString().slice(0, 10)}.json"`);
  res.setHeader('Cache-Control', 'no-store');
  res.json(data);
});

// DELETE /api/me { confirm: "SUPPRIMER" } — suppression définitive du compte (droit à l'effacement).
meRouter.delete('/', async (req, res) => {
  const { user } = currentSession(res);
  const confirm = (req.body ?? {}).confirm as unknown;
  // Le mot de confirmation de chaque langue de l'app.
  if (typeof confirm !== 'string' || !['SUPPRIMER', 'DELETE', 'VERWIJDEREN', 'ИЗТРИЙ', 'حذف'].includes(confirm)) {
    res.status(400).json({ error: 'Confirmation manquante.' });
    return;
  }
  await deleteAccount(user.id);
  res.status(204).end();
});
