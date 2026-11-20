// Devenir modérateur vérifié : le supporter envoie une photo de son abonnement (ou de sa carte de membre),
// l'administrateur de FanTravel, ou 3 modérateurs vérifiés du même club, la regardent et décident. La photo est supprimée dès la décision.
// Validé = modérateur jusqu'à la fin de la saison (31 juillet), à renouveler ensuite.
import { createHmac, randomUUID } from 'node:crypto';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { and, asc, count, desc, eq, gte, inArray } from 'drizzle-orm';
import { db } from '../db/client';
import { club, clubMember, moderationLog, moderatorFlag, user, verificationRequest, verificationVote } from '../db/schema';
import { currentSession, requireAuth } from '../middleware/requireAuth';
import { isActiveModerator, membershipOf } from '../services/matchRoom';
import { decideVerification, FLAG_WINDOW_DAYS, PEER_THRESHOLD, pendingRequest, revokeModerator } from '../services/moderators';
import { adminFeedbackRouter } from './feedback';
import { openReports } from './moderation';
import { adminStatsRouter } from './stats';
import { isAdminEmail, isAdminUser } from '../services/admin';
import {
  IMAGE_TYPES,
  isStorageConfigured,
  MAX_IMAGE_BYTES,
  PROOF_BUCKET,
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
export const CHARTER_VERSION = 2;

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

// ---------- Entre modérateurs du club : /api/clubs/:clubId/verification/peers ----------
// 3 modérateurs vérifiés du club valident un nouveau modérateur, ou retirent le rôle à l'un d'eux.

async function requireClubModerator(req: Request, res: Response): Promise<{ me: { id: string }; clubId: string } | null> {
  const { user: me } = currentSession(res);
  const clubId = clubIdOf(req);
  if (!clubId) {
    res.status(404).json({ error: 'Club introuvable.' });
    return null;
  }
  if (!isActiveModerator(await membershipOf(me.id, clubId))) {
    res.status(403).json({ error: 'Réservé aux modérateurs vérifiés du club.' });
    return null;
  }
  return { me, clubId };
}

// GET /peers/requests — demandes en attente pour ce club (sauf la sienne), avec la photo (lien de 10 minutes).
clubVerificationRouter.get('/peers/requests', async (req, res) => {
  const ctx = await requireClubModerator(req, res);
  if (!ctx) return;
  const rows = await db
    .select({
      id: verificationRequest.id,
      proofPath: verificationRequest.proofUrl,
      declaredName: verificationRequest.declaredName,
      challengeCode: verificationRequest.challengeCode,
      createdAt: verificationRequest.createdAt,
      user: { id: user.id, name: user.name, image: user.image },
    })
    .from(verificationRequest)
    .innerJoin(user, eq(verificationRequest.userId, user.id))
    .where(and(eq(verificationRequest.clubId, ctx.clubId), eq(verificationRequest.status, 'pending')))
    .orderBy(asc(verificationRequest.createdAt))
    .limit(20);
  const votes = rows.length
    ? await db
        .select({ requestId: verificationVote.requestId, moderatorId: verificationVote.moderatorId })
        .from(verificationVote)
        .where(inArray(verificationVote.requestId, rows.map((r) => r.id)))
    : [];
  const items = await Promise.all(
    rows
      .filter((r) => r.user.id !== ctx.me.id)
      .map(async ({ proofPath, ...r }) => {
        const mine = votes.filter((v) => v.requestId === r.id);
        return {
          ...r,
          proofUrl: proofPath ? await signedUrl(PROOF_BUCKET, proofPath).catch(() => null) : null,
          votes: mine.length,
          votedByMe: mine.some((v) => v.moderatorId === ctx.me.id),
          needed: PEER_THRESHOLD,
        };
      }),
  );
  res.json(items);
});

// POST /peers/requests/:id/confirm — je confirme ce justificatif. Au 3e modérateur, la demande est validée.
clubVerificationRouter.post('/peers/requests/:id/confirm', async (req, res) => {
  const ctx = await requireClubModerator(req, res);
  if (!ctx) return;
  const id = String(req.params.id);
  const request = isUuid(id) ? await pendingRequest(id) : null;
  if (!request || request.clubId !== ctx.clubId) {
    res.status(404).json({ error: 'Demande introuvable ou déjà traitée.' });
    return;
  }
  if (request.userId === ctx.me.id) {
    res.status(403).json({ error: 'Tu ne peux pas confirmer ta propre demande.' });
    return;
  }
  await db.insert(verificationVote).values({ requestId: id, moderatorId: ctx.me.id }).onConflictDoNothing();
  const [{ value: votes }] = await db.select({ value: count() }).from(verificationVote).where(eq(verificationVote.requestId, id));
  if (votes >= PEER_THRESHOLD) {
    await decideVerification(request, true, ctx.me.id, true);
    res.json({ status: 'approved', votes });
    return;
  }
  res.json({ status: 'pending', votes });
});

// GET /peers/moderators — les autres modérateurs vérifiés du club, et si je les ai signalés.
clubVerificationRouter.get('/peers/moderators', async (req, res) => {
  const ctx = await requireClubModerator(req, res);
  if (!ctx) return;
  const mods = await db
    .select({ id: user.id, name: user.name, image: user.image, verifiedUntil: clubMember.verifiedUntil })
    .from(clubMember)
    .innerJoin(user, eq(clubMember.userId, user.id))
    .where(and(eq(clubMember.clubId, ctx.clubId), eq(clubMember.role, 'moderator'), gte(clubMember.verifiedUntil, new Date())))
    .orderBy(asc(user.name));
  const mine = await db
    .select({ targetId: moderatorFlag.targetId })
    .from(moderatorFlag)
    .where(and(eq(moderatorFlag.clubId, ctx.clubId), eq(moderatorFlag.reporterId, ctx.me.id), gte(moderatorFlag.createdAt, flagSince())));
  res.json(mods.filter((m) => m.id !== ctx.me.id).map((m) => ({ ...m, flaggedByMe: mine.some((f) => f.targetId === m.id) })));
});

function flagSince() {
  return new Date(Date.now() - FLAG_WINDOW_DAYS * 86_400_000);
}

// POST /peers/moderators/:userId/flag { reason? } — signaler un modérateur. Au 3e signalement (60 jours), rôle retiré.
clubVerificationRouter.post('/peers/moderators/:userId/flag', async (req, res) => {
  const ctx = await requireClubModerator(req, res);
  if (!ctx) return;
  const targetId = String(req.params.userId);
  if (targetId === ctx.me.id) {
    res.status(400).json({ error: 'Tu ne peux pas te signaler toi-même.' });
    return;
  }
  const target = await membershipOf(targetId, ctx.clubId);
  const [real] = await db
    .select({ role: clubMember.role })
    .from(clubMember)
    .where(and(eq(clubMember.userId, targetId), eq(clubMember.clubId, ctx.clubId)));
  if (!real || !isActiveModerator(target)) {
    res.status(404).json({ error: 'Modérateur introuvable.' });
    return;
  }
  const reasonRaw = (req.body ?? {}).reason;
  const reason = typeof reasonRaw === 'string' && reasonRaw.trim() ? reasonRaw.trim().slice(0, 300) : null;
  await db
    .insert(moderatorFlag)
    .values({ clubId: ctx.clubId, targetId, reporterId: ctx.me.id, reason })
    .onConflictDoUpdate({ target: [moderatorFlag.clubId, moderatorFlag.targetId, moderatorFlag.reporterId], set: { reason, createdAt: new Date() } });
  const [{ value: flags }] = await db
    .select({ value: count() })
    .from(moderatorFlag)
    .where(and(eq(moderatorFlag.clubId, ctx.clubId), eq(moderatorFlag.targetId, targetId), gte(moderatorFlag.createdAt, flagSince())));
  if (flags >= PEER_THRESHOLD) {
    await revokeModerator(targetId, ctx.clubId, ctx.me.id, true);
    res.json({ revoked: true });
    return;
  }
  res.json({ revoked: false });
});

// DELETE /peers/moderators/:userId/flag — retirer mon signalement.
clubVerificationRouter.delete('/peers/moderators/:userId/flag', async (req, res) => {
  const ctx = await requireClubModerator(req, res);
  if (!ctx) return;
  await db
    .delete(moderatorFlag)
    .where(and(eq(moderatorFlag.clubId, ctx.clubId), eq(moderatorFlag.targetId, String(req.params.userId)), eq(moderatorFlag.reporterId, ctx.me.id)));
  res.status(204).end();
});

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
  const request = await pendingRequest(id);
  if (!request) {
    res.status(404).json({ error: 'Demande introuvable ou déjà traitée.' });
    return;
  }
  res.json(await decideVerification(request, approve, admin.id));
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
  if (!(await revokeModerator(userId, clubId, admin.id))) {
    res.status(404).json({ error: 'Modérateur introuvable.' });
    return;
  }
  res.status(204).end();
});

