// Modération de base, par les modérateurs vérifiés de chaque club :
// - tout membre peut signaler un post, un commentaire ou un message de son club ;
// - les modérateurs voient les signalements ouverts, retirent le contenu ou classent sans suite ;
// - ils peuvent mettre un membre en lecture seule (24 h ou 7 jours).
import { Router } from 'express';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '../db/client';
import { club, clubMember, message, post, postComment, report, user } from '../db/schema';
import { currentSession, requireAuth } from '../middleware/requireAuth';
import { emitToRoom } from '../realtime';
import { activeMute, isActiveModerator, membershipOf } from '../services/matchRoom';
import { isUuid } from '../utils/ids';
import { forgetPostImage } from '../services/account';
import { logModeration } from '../services/moderationLog';

export const REPORT_REASON_MAX = 200;
export const MUTE_HOURS = [0, 24, 168] as const;
type TargetType = 'post' | 'comment' | 'message';
const TARGET_TYPES: TargetType[] = ['post', 'comment', 'message'];

interface Target {
  type: TargetType;
  id: string;
  clubId: string;
  authorId: string;
  body: string;
  imageUrl: string | null;
  deleted: boolean;
  // Où se trouve le contenu : le post d'un commentaire, le match d'un message.
  postId: string | null;
  matchId: string | null;
}

async function loadTarget(type: TargetType, id: string): Promise<Target | null> {
  if (type === 'post') {
    const [r] = await db
      .select({ id: post.id, clubId: post.clubId, authorId: post.authorId, body: post.body, imageUrl: post.imageUrl, deletedAt: post.deletedAt })
      .from(post)
      .where(eq(post.id, id))
      .limit(1);
    return r ? { type, id: r.id, clubId: r.clubId, authorId: r.authorId, body: r.body, imageUrl: r.imageUrl, deleted: Boolean(r.deletedAt), postId: r.id, matchId: null } : null;
  }
  if (type === 'comment') {
    const [r] = await db
      .select({ id: postComment.id, postId: postComment.postId, clubId: post.clubId, authorId: postComment.authorId, body: postComment.body, deletedAt: postComment.deletedAt })
      .from(postComment)
      .innerJoin(post, eq(postComment.postId, post.id))
      .where(eq(postComment.id, id))
      .limit(1);
    return r ? { type, id: r.id, clubId: r.clubId, authorId: r.authorId, body: r.body, imageUrl: null, deleted: Boolean(r.deletedAt), postId: r.postId, matchId: null } : null;
  }
  const [r] = await db
    .select({ id: message.id, clubId: message.clubId, matchId: message.matchId, authorId: message.authorId, body: message.body, deletedAt: message.deletedAt })
    .from(message)
    .where(eq(message.id, id))
    .limit(1);
  return r ? { type, id: r.id, clubId: r.clubId, authorId: r.authorId, body: r.body, imageUrl: null, deleted: Boolean(r.deletedAt), postId: null, matchId: r.matchId } : null;
}

async function removeTarget(t: Target): Promise<void> {
  const now = new Date();
  if (t.type === 'post') {
    await db.update(post).set({ deletedAt: now, imageUrl: null }).where(eq(post.id, t.id));
    forgetPostImage(t.imageUrl);
  }
  else if (t.type === 'comment') await db.update(postComment).set({ deletedAt: now }).where(eq(postComment.id, t.id));
  else {
    await db.update(message).set({ deletedAt: now }).where(eq(message.id, t.id));
    if (t.matchId) emitToRoom(t.matchId, t.clubId, 'message:delete', { id: t.id });
  }
}

function parseTarget(body: unknown): { type: TargetType; id: string } | null {
  const b = (body ?? {}) as { type?: unknown; id?: unknown };
  return TARGET_TYPES.includes(b.type as TargetType) && isUuid(b.id) ? { type: b.type as TargetType, id: b.id } : null;
}

const lastReport = new Map<string, number>();

// ---------- /api/reports ----------

export const reportsRouter = Router();
reportsRouter.use(requireAuth);

// POST /api/reports { type, id, reason? } — signaler (membres du club du contenu).
reportsRouter.post('/', async (req, res) => {
  const { user: me } = currentSession(res);
  const parsed = parseTarget(req.body);
  const rawReason = (req.body ?? {}).reason as unknown;
  const reason = typeof rawReason === 'string' ? rawReason.trim().slice(0, REPORT_REASON_MAX) || null : null;
  if (!parsed) {
    res.status(400).json({ error: 'Signalement invalide.' });
    return;
  }
  const target = await loadTarget(parsed.type, parsed.id);
  if (!target || target.deleted) {
    res.status(404).json({ error: 'Contenu introuvable.' });
    return;
  }
  if (!(await membershipOf(me.id, target.clubId))) {
    res.status(403).json({ error: 'Réservé aux membres du club.' });
    return;
  }
  if (target.authorId === me.id) {
    res.status(400).json({ error: 'Tu ne peux pas signaler ton propre contenu.' });
    return;
  }
  const now = Date.now();
  if (now - (lastReport.get(me.id) ?? 0) < 3_000) {
    res.status(429).json({ error: 'Attends quelques secondes avant un autre signalement.' });
    return;
  }
  lastReport.set(me.id, now);

  await db
    .insert(report)
    .values({ clubId: target.clubId, targetType: target.type, targetId: target.id, reporterId: me.id, reason })
    .onConflictDoNothing();
  res.status(204).end();
});

// POST /api/reports/resolve { type, id, action: 'remove' | 'dismiss' } — modérateur du club du contenu.
// Clôt tous les signalements ouverts de ce contenu.
reportsRouter.post('/resolve', async (req, res) => {
  const { user: me } = currentSession(res);
  const parsed = parseTarget(req.body);
  const action = (req.body ?? {}).action as unknown;
  if (!parsed || (action !== 'remove' && action !== 'dismiss')) {
    res.status(400).json({ error: 'Requête invalide.' });
    return;
  }
  const target = await loadTarget(parsed.type, parsed.id);
  if (!target) {
    res.status(404).json({ error: 'Contenu introuvable.' });
    return;
  }
  if (!isActiveModerator(await membershipOf(me.id, target.clubId))) {
    res.status(403).json({ error: 'Réservé aux modérateurs vérifiés du club.' });
    return;
  }
  if (action === 'remove' && !target.deleted) await removeTarget(target);
  await logModeration({
    clubId: target.clubId,
    actorId: me.id,
    action: action === 'remove' ? 'content_removed' : 'report_dismissed',
    targetType: target.type,
    targetId: target.id,
    details: target.body || '📷',
  });
  await db
    .update(report)
    .set({ resolvedAt: new Date(), resolvedBy: me.id, resolution: action === 'remove' ? 'removed' : 'dismissed' })
    .where(and(eq(report.targetType, target.type), eq(report.targetId, target.id), isNull(report.resolvedAt)));
  res.status(204).end();
});

// ---------- /api/clubs/:clubId/... (modérateurs) ----------

// Monté sur /api/clubs/:clubId : chaque route exige la connexion (le reste de /api/clubs reste public).
export const clubModerationRouter = Router({ mergeParams: true });

async function requireClubModerator(req: { params: unknown }, res: Parameters<typeof currentSession>[0]) {
  const clubId = (req.params as { clubId?: string }).clubId;
  const { user: me } = currentSession(res);
  if (!isUuid(clubId)) {
    res.status(404).json({ error: 'Club introuvable.' });
    return null;
  }
  if (!isActiveModerator(await membershipOf(me.id, clubId))) {
    res.status(403).json({ error: 'Réservé aux modérateurs vérifiés du club.' });
    return null;
  }
  return { clubId, me };
}

// GET /api/clubs/:clubId/reports — signalements ouverts, regroupés par contenu (le plus ancien d'abord).
// Signalements ouverts, regroupés par contenu (le plus ancien d'abord) : un club, ou tous (administrateur).
export async function openReports(clubId: string | null, actorId: string) {
  const open = await db
    .select({ clubId: report.clubId, clubName: club.name, targetType: report.targetType, targetId: report.targetId, reason: report.reason, createdAt: report.createdAt })
    .from(report)
    .innerJoin(club, eq(report.clubId, club.id))
    .where(clubId ? and(eq(report.clubId, clubId), isNull(report.resolvedAt)) : isNull(report.resolvedAt))
    .orderBy(asc(report.createdAt))
    .limit(500);

  type Group = { type: TargetType; id: string; clubId: string; clubName: string; count: number; reasons: string[]; firstReportedAt: Date };
  const groups = new Map<string, Group>();
  for (const r of open) {
    const key = `${r.targetType}:${r.targetId}`;
    const g = groups.get(key) ?? { type: r.targetType, id: r.targetId, clubId: r.clubId, clubName: r.clubName, count: 0, reasons: [], firstReportedAt: r.createdAt };
    g.count += 1;
    if (r.reason && g.reasons.length < 5) g.reasons.push(r.reason);
    groups.set(key, g);
  }

  const items = [];
  const alreadyGone: Group[] = [];
  for (const g of groups.values()) {
    const t = await loadTarget(g.type, g.id);
    // Contenu déjà supprimé (par son auteur ou un autre modérateur) : on clôt sans le montrer.
    if (!t || t.deleted) {
      alreadyGone.push(g);
      continue;
    }
    items.push({ ...g, body: t.body, imageUrl: t.imageUrl, postId: t.postId, matchId: t.matchId, authorId: t.authorId });
  }
  for (const g of alreadyGone) {
    await db
      .update(report)
      .set({ resolvedAt: new Date(), resolvedBy: actorId, resolution: 'removed' })
      .where(and(eq(report.targetType, g.type), eq(report.targetId, g.id), isNull(report.resolvedAt)));
  }

  const authorIds = [...new Set(items.map((i) => i.authorId))];
  const authors = authorIds.length
    ? await db
        .select({ id: user.id, clubId: clubMember.clubId, name: user.name, image: user.image, mutedUntil: clubMember.mutedUntil })
        .from(user)
        .leftJoin(clubMember, eq(clubMember.userId, user.id))
        .where(inArray(user.id, authorIds))
    : [];

  return items.map(({ authorId, ...item }) => {
    const a = authors.find((x) => x.id === authorId && x.clubId === item.clubId) ?? authors.find((x) => x.id === authorId);
    const mutedUntil = a && a.clubId === item.clubId ? activeMute(a)?.toISOString() ?? null : null;
    return { ...item, author: { id: authorId, name: a?.name ?? '—', image: a?.image ?? null, mutedUntil } };
  });
}

// GET /api/clubs/:clubId/reports — file d'un club, pour ses modérateurs.
clubModerationRouter.get('/reports', requireAuth, async (req, res) => {
  const ctx = await requireClubModerator(req, res);
  if (!ctx) return;
  res.json(await openReports(ctx.clubId, ctx.me.id));
});

// POST /api/clubs/:clubId/members/:userId/mute { hours: 0 | 24 | 168 } — lecture seule (0 = lever).
// Un modérateur vérifié ne peut pas être mis en sourdine par un autre.
clubModerationRouter.post('/members/:userId/mute', requireAuth, async (req, res) => {
  const ctx = await requireClubModerator(req, res);
  if (!ctx) return;
  const targetId = String(req.params.userId);
  const hours = Number((req.body ?? {}).hours);
  if (!MUTE_HOURS.includes(hours as (typeof MUTE_HOURS)[number]) || targetId === ctx.me.id) {
    res.status(400).json({ error: 'Durée invalide.' });
    return;
  }
  const target = await membershipOf(targetId, ctx.clubId);
  if (!target) {
    res.status(404).json({ error: 'Membre introuvable.' });
    return;
  }
  if (isActiveModerator(target)) {
    res.status(403).json({ error: 'Impossible de mettre un modérateur en lecture seule.' });
    return;
  }
  const mutedUntil = hours === 0 ? null : new Date(Date.now() + hours * 3_600_000);
  await db
    .update(clubMember)
    .set({ mutedUntil })
    .where(and(eq(clubMember.userId, targetId), eq(clubMember.clubId, ctx.clubId)));
  await logModeration({
    clubId: ctx.clubId,
    actorId: ctx.me.id,
    action: hours === 0 ? 'member_unmuted' : 'member_muted',
    targetType: 'user',
    targetId,
    details: hours === 0 ? null : hours === 24 ? '24 h' : '7 jours',
  });
  res.json({ mutedUntil: mutedUntil?.toISOString() ?? null });
});
