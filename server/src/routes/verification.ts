// Devenir modérateur vérifié : le supporter envoie une photo de son abonnement (ou de sa carte de membre),
// l'administrateur de FanTravel la regarde et décide. La photo est supprimée dès la décision.
// Validé = modérateur jusqu'à la fin de la saison (31 juillet), à renouveler ensuite.
import { createHmac, randomUUID } from 'node:crypto';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { and, asc, desc, eq, gte } from 'drizzle-orm';
import { db } from '../db/client';
import { club, clubMember, moderationLog, user, verificationRequest } from '../db/schema';
import { currentSession, requireAuth } from '../middleware/requireAuth';
import { isActiveModerator, membershipOf } from '../services/matchRoom';
import { dateLocale, notifyUsers, tr } from '../services/push';
import { inBackground } from '../services/background';
import { endOfSeason } from '../services/season';
import { logModeration } from '../services/moderationLog';
import { adminFeedbackRouter } from './feedback';
import { openReports } from './moderation';
import { adminStatsRouter } from './stats';
import { isAdminEmail, isAdminUser } from '../services/admin';
import {
  IMAGE_TYPES,
  isStorageConfigured,
  MAX_IMAGE_BYTES,
  PROOF_BUCKET,
  removeObjects,
  signedUrl,
  sniffImageType,
  uploadImage,
} from '../services/storage';
import { isUuid } from '../utils/ids';

// Administrateurs : voir services/admin.ts.
export { isAdminEmail } from '../services/admin';

// ---------- Code à recopier sur la photo ----------
// Propre à chaque supporter, club et jour, impossible à deviner (signé avec le secret du serveur).
// Il prouve que la photo a été prise avec la carte en main, au moment de la demande.
const CODE_ALPHABET = 'ACDEFGHJKMNPQRTUVWXY3479'; // sans caractères ambigus (0/O, 1/I/L, 5/S, 8/B…)

export function challengeCode(userId: string, clubId: string, day: string): string {
  const secret = process.env.BETTER_AUTH_SECRET ?? 'dev';
  const digest = createHmac('sha256', secret).update(`${userId}:${clubId}:${day}`).digest();
  let code = '';
  for (let i = 0; i < 4; i++) code += CODE_ALPHABET[digest[i] % CODE_ALPHABET.length];
  return `FT-${code}`;
}

const dayOf = (date: Date) => date.toISOString().slice(0, 10);

// Le code d'aujourd'hui, ou celui d'hier (photo prise juste avant minuit).
function acceptedCode(userId: string, clubId: string, submitted: unknown, now = new Date()): string | null {
  if (typeof submitted !== 'string') return null;
  const today = challengeCode(userId, clubId, dayOf(now));
  const yesterday = challengeCode(userId, clubId, dayOf(new Date(now.getTime() - 86_400_000)));
  return submitted === today || submitted === yesterday ? submitted : null;
}

export const DECLARED_NAME_MAX = 80;
// Version en vigueur de /charte-moderateurs.html : à augmenter si la charte change.
export const CHARTER_VERSION = 1;

// ---------- Côté supporter : /api/clubs/:clubId/verification ----------

export const clubVerificationRouter = Router({ mergeParams: true });
clubVerificationRouter.use(requireAuth);

function clubIdOf(req: Request): string | null {
  const clubId = (req.params as { clubId?: string }).clubId;
  return isUuid(clubId) ? clubId : null;
}

// GET — où en est ma demande pour ce club.
clubVerificationRouter.get('/', async (req, res) => {
  const { user: me } = currentSession(res);
  const clubId = clubIdOf(req);
  if (!clubId) {
    res.status(404).json({ error: 'Club introuvable.' });
    return;
  }
  const membership = await membershipOf(me.id, clubId);
  if (!membership) {
    res.status(403).json({ error: 'Réservé aux membres du club.' });
    return;
  }
  const [latest] = await db
    .select({ status: verificationRequest.status, createdAt: verificationRequest.createdAt, reviewedAt: verificationRequest.reviewedAt })
    .from(verificationRequest)
    .where(and(eq(verificationRequest.userId, me.id), eq(verificationRequest.clubId, clubId)))
    .orderBy(desc(verificationRequest.createdAt))
    .limit(1);

  // L'administrateur est modérateur partout, sans date de fin.
  if (await isAdminUser(me.id)) {
    res.json({ status: 'approved', verifiedUntil: null, admin: true, uploadsEnabled: isStorageConfigured(), challengeCode: '', charterVersion: CHARTER_VERSION });
    return;
  }
  const active = isActiveModerator(membership);
  res.json({
    status: active ? 'approved' : latest?.status === 'pending' ? 'pending' : latest?.status === 'rejected' ? 'rejected' : 'none',
    verifiedUntil: active ? membership.verifiedUntil : null,
    uploadsEnabled: isStorageConfigured(),
    challengeCode: challengeCode(me.id, clubId, dayOf(new Date())),
    charterVersion: CHARTER_VERSION,
  });
});

const lastProof = new Map<string, number>();

// POST — envoyer le justificatif (photo JPEG ou WebP, 2 Mo max, déjà réduite par l'app).
clubVerificationRouter.post(
  '/',
  express.raw({ type: (req) => String(req.headers['content-type'] ?? '').startsWith('image/'), limit: MAX_IMAGE_BYTES }),
  async (req, res) => {
    const { user: me } = currentSession(res);
    const clubId = clubIdOf(req);
    if (!clubId) {
      res.status(404).json({ error: 'Club introuvable.' });
      return;
    }
    if (!isStorageConfigured()) {
      res.status(503).json({ error: 'L’envoi de photos n’est pas encore activé.' });
      return;
    }
    const membership = await membershipOf(me.id, clubId);
    if (!membership) {
      res.status(403).json({ error: 'Réservé aux membres du club.' });
      return;
    }
    if (isActiveModerator(membership)) {
      res.status(409).json({ error: 'Tu es déjà modérateur vérifié.' });
      return;
    }
    const [pending] = await db
      .select({ id: verificationRequest.id })
      .from(verificationRequest)
      .where(and(eq(verificationRequest.userId, me.id), eq(verificationRequest.clubId, clubId), eq(verificationRequest.status, 'pending')))
      .limit(1);
    if (pending) {
      res.status(409).json({ error: 'Ta demande est déjà en cours d’examen.' });
      return;
    }
    // Nom et code passent dans l'adresse : le corps de la requête est la photo brute.
    const rawName = typeof req.query.name === 'string' ? req.query.name.replace(/\s+/g, ' ').trim() : '';
    if (rawName.length < 2 || rawName.length > DECLARED_NAME_MAX) {
      res.status(400).json({ error: 'Indique le nom écrit sur ta carte.' });
      return;
    }
    if (req.query.charter !== String(CHARTER_VERSION)) {
      res.status(400).json({ error: 'Lis et accepte la charte des modérateurs avant d’envoyer ta demande.' });
      return;
    }
    const code = acceptedCode(me.id, clubId, req.query.code);
    if (!code) {
      res.status(400).json({ error: 'Code expiré : recharge la page et reprends la photo avec le nouveau code.' });
      return;
    }
    const bytes = Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : null;
    const type = bytes ? sniffImageType(bytes) : null;
    if (!bytes || !type) {
      res.status(415).json({ error: 'Photo JPEG ou WebP attendue.' });
      return;
    }
    const now = Date.now();
    if (now - (lastProof.get(me.id) ?? 0) < 10_000) {
      res.status(429).json({ error: 'Attends quelques secondes avant de réessayer.' });
      return;
    }
    lastProof.set(me.id, now);

    const path = `${clubId}/${me.id}/${randomUUID()}.${IMAGE_TYPES[type]}`;
    await uploadImage(path, bytes, type, PROOF_BUCKET);
    await db
      .insert(verificationRequest)
      .values({
        userId: me.id,
        clubId,
        method: 'proof',
        proofUrl: path,
        declaredName: rawName,
        challengeCode: code,
        charterVersion: CHARTER_VERSION,
        charterAcceptedAt: new Date(),
      });
    res.status(201).json({ status: 'pending' });
  },
);

// ---------- Côté administrateur : /api/admin ----------

export const adminRouter = Router();
adminRouter.use(requireAuth, (_req: Request, res: Response, next: NextFunction) => {
  if (!isAdminEmail(currentSession(res).user.email)) {
    res.status(403).json({ error: 'Réservé à l’administrateur.' });
    return;
  }
  next();
});

// GET /api/admin/reports — signalements ouverts de tous les clubs.
adminRouter.get('/reports', async (_req, res) => {
  res.json(await openReports(null, currentSession(res).user.id));
});

// Statistiques (même protection administrateur).
adminRouter.use('/stats', adminStatsRouter);

// Avis des testeurs (même protection administrateur).
adminRouter.use('/feedback', adminFeedbackRouter);

// GET /api/admin/verifications — demandes en attente, avec un lien de 10 minutes vers chaque photo.
adminRouter.get('/verifications', async (_req, res) => {
  const rows = await db
    .select({
      id: verificationRequest.id,
      proofPath: verificationRequest.proofUrl,
      declaredName: verificationRequest.declaredName,
      challengeCode: verificationRequest.challengeCode,
      createdAt: verificationRequest.createdAt,
      user: { id: user.id, name: user.name, email: user.email, image: user.image },
      club: { id: club.id, name: club.name, logoUrl: club.logoUrl },
    })
    .from(verificationRequest)
    .innerJoin(user, eq(verificationRequest.userId, user.id))
    .innerJoin(club, eq(verificationRequest.clubId, club.id))
    .where(eq(verificationRequest.status, 'pending'))
    .orderBy(asc(verificationRequest.createdAt))
    .limit(50);

  const items = await Promise.all(
    rows.map(async ({ proofPath, ...r }) => ({
      ...r,
      proofUrl: proofPath ? await signedUrl(PROOF_BUCKET, proofPath).catch(() => null) : null,
    })),
  );
  res.json(items);
});

// POST /api/admin/verifications/:id { approve: boolean }
adminRouter.post('/verifications/:id', async (req, res) => {
  const { user: admin } = currentSession(res);
  const id = req.params.id;
  const approve = (req.body ?? {}).approve as unknown;
  if (!isUuid(id) || typeof approve !== 'boolean') {
    res.status(400).json({ error: 'Requête invalide.' });
    return;
  }
  const [request] = await db
    .select({ id: verificationRequest.id, userId: verificationRequest.userId, clubId: verificationRequest.clubId, proofPath: verificationRequest.proofUrl, clubName: club.name })
    .from(verificationRequest)
    .innerJoin(club, eq(verificationRequest.clubId, club.id))
    .where(and(eq(verificationRequest.id, id), eq(verificationRequest.status, 'pending')))
    .limit(1);
  if (!request) {
    res.status(404).json({ error: 'Demande introuvable ou déjà traitée.' });
    return;
  }

  const until = endOfSeason();
  await db.transaction(async (tx) => {
    await tx
      .update(verificationRequest)
      .set({ status: approve ? 'approved' : 'rejected', reviewedBy: admin.id, reviewedAt: new Date(), proofUrl: null, declaredName: null })
      .where(eq(verificationRequest.id, request.id));
    if (approve) {
      await tx
        .update(clubMember)
        .set({ role: 'moderator', verifiedUntil: until, verificationMethod: 'proof', mutedUntil: null })
        .where(and(eq(clubMember.userId, request.userId), eq(clubMember.clubId, request.clubId)));
    }
  });

  if (approve) {
    await logModeration({ clubId: request.clubId, actorId: admin.id, action: 'moderator_approved', targetType: 'user', targetId: request.userId });
  }

  // Justificatif supprimé quelle que soit la décision : on ne garde aucune pièce personnelle.
  if (request.proofPath) {
    const path = request.proofPath;
    inBackground('Suppression du justificatif', () => removeObjects(PROOF_BUCKET, [path]));
  }
  inBackground('Notification vérification', () =>
    notifyUsers([request.userId], (locale) =>
      approve
        ? {
            title: tr(locale, { fr: '✅ Tu es modérateur vérifié', en: '✅ You are a verified moderator', nl: '✅ Je bent geverifieerd moderator' }),
            body: `${request.clubName} · ${tr(locale, { fr: 'jusqu’au', en: 'until', nl: 'tot' })} ${until.toLocaleDateString(dateLocale(locale))}`,
            url: '/',
            tag: `verification-${request.clubId}`,
          }
        : {
            title: tr(locale, { fr: 'Vérification refusée', en: 'Verification declined', nl: 'Verificatie afgewezen' }),
            body: tr(locale, {
              fr: 'Le justificatif n’a pas pu être validé. Tu peux en envoyer un autre depuis ton profil.',
              en: 'Your proof could not be validated. You can send another one from your profile.',
              nl: 'Je bewijs kon niet worden goedgekeurd. Je kunt een nieuw bewijs sturen vanuit je profiel.',
            }),
            url: '/',
            tag: `verification-${request.clubId}`,
          },
    ),
  );
  res.json({ status: approve ? 'approved' : 'rejected', verifiedUntil: approve ? until : null });
});

// GET /api/admin/moderators — modérateurs en poste, avec leurs dernières actions (30 derniers jours).
adminRouter.get('/moderators', async (_req, res) => {
  const now = new Date();
  const mods = await db
    .select({
      user: { id: user.id, name: user.name, email: user.email, image: user.image },
      club: { id: club.id, name: club.name, logoUrl: club.logoUrl },
      verifiedUntil: clubMember.verifiedUntil,
      verificationMethod: clubMember.verificationMethod,
    })
    .from(clubMember)
    .innerJoin(user, eq(clubMember.userId, user.id))
    .innerJoin(club, eq(clubMember.clubId, club.id))
    .where(and(eq(clubMember.role, 'moderator'), gte(clubMember.verifiedUntil, now)))
    .orderBy(asc(club.name), asc(user.name))
    .limit(200);

  const since = new Date(now.getTime() - 30 * 86_400_000);
  const recent = await db
    .select({
      actorId: moderationLog.actorId,
      clubId: moderationLog.clubId,
      action: moderationLog.action,
      details: moderationLog.details,
      createdAt: moderationLog.createdAt,
    })
    .from(moderationLog)
    .where(gte(moderationLog.createdAt, since))
    .orderBy(desc(moderationLog.createdAt))
    .limit(2000);

  res.json(
    mods.map((m) => {
      const actions = recent.filter((r) => r.actorId === m.user.id && r.clubId === m.club.id);
      return { ...m, actionCount30d: actions.length, recentActions: actions.slice(0, 10).map(({ actorId: _a, clubId: _c, ...a }) => a) };
    }),
  );
});

// POST /api/admin/moderators/:userId/:clubId/revoke — retire le rôle (redevient simple supporter).
adminRouter.post('/moderators/:userId/:clubId/revoke', async (req, res) => {
  const { user: admin } = currentSession(res);
  const userId = String(req.params.userId);
  const clubId = String(req.params.clubId);
  if (!isUuid(clubId)) {
    res.status(404).json({ error: 'Modérateur introuvable.' });
    return;
  }
  const updated = await db
    .update(clubMember)
    .set({ role: 'fan', verifiedUntil: null, verificationMethod: null })
    .where(and(eq(clubMember.userId, userId), eq(clubMember.clubId, clubId), eq(clubMember.role, 'moderator')))
    .returning({ userId: clubMember.userId });
  if (updated.length === 0) {
    res.status(404).json({ error: 'Modérateur introuvable.' });
    return;
  }
  await logModeration({ clubId, actorId: admin.id, action: 'moderator_revoked', targetType: 'user', targetId: userId });
  res.status(204).end();
});

