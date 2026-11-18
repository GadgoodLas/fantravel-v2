// Devenir modérateur vérifié : le supporter envoie une photo de son abonnement (ou de sa carte de membre),
// l'administrateur de FanTravel la regarde et décide. La photo est supprimée dès la décision.
// Validé = modérateur jusqu'à la fin de la saison (31 juillet), à renouveler ensuite.
import { randomUUID } from 'node:crypto';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '../db/client';
import { club, clubMember, user, verificationRequest } from '../db/schema';
import { currentSession, requireAuth } from '../middleware/requireAuth';
import { isActiveModerator, membershipOf } from '../services/matchRoom';
import { notifyUsers } from '../services/push';
import { inBackground } from '../services/background';
import { endOfSeason } from '../services/season';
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

// Administrateurs : emails listés dans ADMIN_EMAILS (séparés par des virgules).
export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const admins = (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return admins.includes(email.trim().toLowerCase());
}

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

  const active = isActiveModerator(membership);
  res.json({
    status: active ? 'approved' : latest?.status === 'pending' ? 'pending' : latest?.status === 'rejected' ? 'rejected' : 'none',
    verifiedUntil: active ? membership.verifiedUntil : null,
    uploadsEnabled: isStorageConfigured(),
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
    await db.insert(verificationRequest).values({ userId: me.id, clubId, method: 'proof', proofUrl: path });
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

// GET /api/admin/verifications — demandes en attente, avec un lien de 10 minutes vers chaque photo.
adminRouter.get('/verifications', async (_req, res) => {
  const rows = await db
    .select({
      id: verificationRequest.id,
      proofPath: verificationRequest.proofUrl,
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
      .set({ status: approve ? 'approved' : 'rejected', reviewedBy: admin.id, reviewedAt: new Date(), proofUrl: null })
      .where(eq(verificationRequest.id, request.id));
    if (approve) {
      await tx
        .update(clubMember)
        .set({ role: 'moderator', verifiedUntil: until, verificationMethod: 'proof', mutedUntil: null })
        .where(and(eq(clubMember.userId, request.userId), eq(clubMember.clubId, request.clubId)));
    }
  });

  // Justificatif supprimé quelle que soit la décision : on ne garde aucune pièce personnelle.
  if (request.proofPath) {
    const path = request.proofPath;
    inBackground('Suppression du justificatif', () => removeObjects(PROOF_BUCKET, [path]));
  }
  inBackground('Notification vérification', () =>
    notifyUsers([request.userId], (locale) =>
      approve
        ? {
            title: locale === 'fr' ? '✅ Tu es modérateur vérifié' : '✅ You are a verified moderator',
            body:
              locale === 'fr'
                ? `${request.clubName} · jusqu'au ${until.toLocaleDateString('fr-FR')}`
                : `${request.clubName} · until ${until.toLocaleDateString('en-GB')}`,
            url: '/',
            tag: `verification-${request.clubId}`,
          }
        : {
            title: locale === 'fr' ? 'Vérification refusée' : 'Verification declined',
            body:
              locale === 'fr'
                ? 'Le justificatif n’a pas pu être validé. Tu peux en envoyer un autre depuis ton profil.'
                : 'Your proof could not be validated. You can send another one from your profile.',
            url: '/',
            tag: `verification-${request.clubId}`,
          },
    ),
  );
  res.json({ status: approve ? 'approved' : 'rejected', verifiedUntil: approve ? until : null });
});
