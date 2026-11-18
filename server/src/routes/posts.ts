// Fil du club : posts, réactions ⚽ et commentaires.
// Règle : lire est libre ; poster, réagir et commenter sont réservés aux membres du club.
// Supprimer : l'auteur, ou un modérateur vérifié du club.
import { randomUUID } from 'node:crypto';
import express, { Router, type Response } from 'express';
import { and, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { post, postComment, postReaction, user } from '../db/schema';
import { currentSession, optionalSession, requireAuth } from '../middleware/requireAuth';
import { isUuid } from '../utils/ids';
import { isActiveModerator, membershipOf, rejectIfMuted } from '../services/matchRoom';
import { forgetPostImage } from '../services/account';
import { logModeration } from '../services/moderationLog';
import {
  IMAGE_TYPES,
  isOwnImagePath,
  isStorageConfigured,
  MAX_IMAGE_BYTES,
  publicImageUrl,
  sniffImageType,
  uploadImage,
} from '../services/storage';

export const POST_MAX_LENGTH = 500;
export const COMMENT_MAX_LENGTH = 300;
const PAGE_SIZE = 20;

// Anti-flood simple, en mémoire : un post toutes les 20 s, un commentaire toutes les 5 s par personne.
const lastWrite = new Map<string, number>();
function tooFast(key: string, minIntervalMs: number): boolean {
  const now = Date.now();
  const previous = lastWrite.get(key) ?? 0;
  if (now - previous < minIntervalMs) return true;
  lastWrite.set(key, now);
  return false;
}

// Texte d'un post ou d'un commentaire : obligatoire, longueur limitée, espaces superflus retirés.
export function cleanBody(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length === 0 || text.length > max) return null;
  return text;
}

const membership = membershipOf;

function forbidden(res: Response) {
  res.status(403).json({ error: 'Réservé aux membres du club.' });
}

// ---------- Fil d'un club : /api/clubs/:clubId/posts ----------

export const clubPostsRouter = Router({ mergeParams: true });

// GET — 20 posts par page, du plus récent au plus ancien ; `?before=<date ISO>` pour la suite.
clubPostsRouter.get('/', async (req, res) => {
  const clubId = (req.params as { clubId?: string }).clubId;
  if (!isUuid(clubId)) {
    res.status(404).json({ error: 'Club introuvable.' });
    return;
  }
  const before = typeof req.query.before === 'string' ? new Date(req.query.before) : null;
  if (before && Number.isNaN(before.getTime())) {
    res.status(400).json({ error: 'Paramètre « before » invalide.' });
    return;
  }

  const viewer = await optionalSession(req);
  const viewerId = viewer?.user.id ?? null;
  const viewerMembership = viewerId ? await membership(viewerId, clubId) : null;
  const viewerIsModerator = isActiveModerator(viewerMembership);

  const rows = await db
    .select({
      id: post.id,
      body: post.body,
      imageUrl: post.imageUrl,
      createdAt: post.createdAt,
      author: { id: user.id, name: user.name, image: user.image },
      reactionCount: sql<number>`(select count(*)::int from ${postReaction} where ${postReaction.postId} = ${post.id})`,
      commentCount: sql<number>`(select count(*)::int from ${postComment} where ${postComment.postId} = ${post.id} and ${postComment.deletedAt} is null)`,
      reactedByMe: viewerId
        ? sql<boolean>`exists(select 1 from ${postReaction} where ${postReaction.postId} = ${post.id} and ${postReaction.userId} = ${viewerId})`
        : sql<boolean>`false`,
    })
    .from(post)
    .innerJoin(user, eq(post.authorId, user.id))
    .where(and(eq(post.clubId, clubId), isNull(post.deletedAt), before ? lt(post.createdAt, before) : undefined))
    .orderBy(desc(post.createdAt))
    .limit(PAGE_SIZE + 1);

  const page = rows.slice(0, PAGE_SIZE).map((p) => ({
    ...p,
    canDelete: Boolean(viewerId && (p.author.id === viewerId || viewerIsModerator)),
  }));

  res.json({
    posts: page,
    nextBefore: rows.length > PAGE_SIZE ? page[page.length - 1].createdAt : null,
    viewer: { signedIn: Boolean(viewerId), isMember: Boolean(viewerMembership) },
  });
});

// POST /images — envoyer une photo avant de publier (membres du club uniquement).
// Corps : l'image brute (JPEG ou WebP, 2 Mo max), déjà réduite par l'app.
clubPostsRouter.post(
  '/images',
  requireAuth,
  express.raw({ type: (req) => String(req.headers['content-type'] ?? '').startsWith('image/'), limit: MAX_IMAGE_BYTES }),
  async (req, res) => {
    const clubId = (req.params as { clubId?: string }).clubId;
    const { user: me } = currentSession(res);
    if (!isUuid(clubId)) {
      res.status(404).json({ error: 'Club introuvable.' });
      return;
    }
    if (!isStorageConfigured()) {
      res.status(503).json({ error: 'L’envoi de photos n’est pas encore activé.' });
      return;
    }
    const writer = await membership(me.id, clubId);
    if (!writer) return forbidden(res);
    if (rejectIfMuted(res, writer)) return;

    const bytes = Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : null;
    const type = bytes ? sniffImageType(bytes) : null;
    if (!bytes || !type) {
      res.status(415).json({ error: 'Photo JPEG ou WebP attendue.' });
      return;
    }
    if (tooFast(`image:${me.id}`, 3_000)) {
      res.status(429).json({ error: 'Attends quelques secondes avant d’envoyer une autre photo.' });
      return;
    }

    const path = `${clubId}/${me.id}/${randomUUID()}.${IMAGE_TYPES[type]}`;
    await uploadImage(path, bytes, type);
    res.status(201).json({ path, url: publicImageUrl(path) });
  },
);

// POST — publier (membres du club uniquement). Texte, photo, ou les deux.
clubPostsRouter.post('/', requireAuth, async (req, res) => {
  const clubId = (req.params as { clubId?: string }).clubId;
  const { user: me } = currentSession(res);
  if (!isUuid(clubId)) {
    res.status(404).json({ error: 'Club introuvable.' });
    return;
  }
  const input = (req.body ?? {}) as { body?: unknown; imagePath?: unknown };
  const hasImage = input.imagePath !== undefined && input.imagePath !== null && input.imagePath !== '';
  if (hasImage && !isOwnImagePath(input.imagePath, clubId, me.id)) {
    res.status(400).json({ error: 'Photo invalide.' });
    return;
  }
  const rawBody = typeof input.body === 'string' ? input.body : '';
  const body = rawBody.trim() === '' && hasImage ? '' : cleanBody(rawBody, POST_MAX_LENGTH);
  if (body === null) {
    res.status(400).json({ error: `Le post doit contenir entre 1 et ${POST_MAX_LENGTH} caractères.` });
    return;
  }
  const writer = await membership(me.id, clubId);
  if (!writer) return forbidden(res);
  if (rejectIfMuted(res, writer)) return;
  if (tooFast(`post:${me.id}`, 20_000)) {
    res.status(429).json({ error: 'Attends quelques secondes avant de reposter.' });
    return;
  }

  const imageUrl = hasImage ? publicImageUrl(input.imagePath as string) : null;
  const [created] = await db
    .insert(post)
    .values({ clubId, authorId: me.id, body, imageUrl })
    .returning({ id: post.id, createdAt: post.createdAt });
  res.status(201).json({
    id: created.id,
    body,
    imageUrl,
    createdAt: created.createdAt,
    author: { id: me.id, name: me.name, image: me.image ?? null },
    reactionCount: 0,
    commentCount: 0,
    reactedByMe: false,
    canDelete: true,
  });
});

// ---------- Un post : /api/posts/:postId ----------

export const postsRouter = Router();

async function loadPost(postId: unknown) {
  if (!isUuid(postId)) return null;
  const [row] = await db
    .select({ id: post.id, clubId: post.clubId, authorId: post.authorId, imageUrl: post.imageUrl, body: post.body })
    .from(post)
    .where(and(eq(post.id, postId), isNull(post.deletedAt)))
    .limit(1);
  return row ?? null;
}

// DELETE — supprimer son post (ou n'importe quel post si modérateur vérifié)
postsRouter.delete('/:postId', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const target = await loadPost(req.params.postId);
  if (!target) {
    res.status(404).json({ error: 'Post introuvable.' });
    return;
  }
  if (target.authorId !== me.id && !isActiveModerator(await membership(me.id, target.clubId))) {
    res.status(403).json({ error: 'Seul l’auteur ou un modérateur peut supprimer ce post.' });
    return;
  }
  // Le texte reste masqué en base (traces de modération) ; la photo, elle, est effacée du stockage.
  await db.update(post).set({ deletedAt: new Date(), imageUrl: null }).where(eq(post.id, target.id));
  forgetPostImage(target.imageUrl);
  if (target.authorId !== me.id) {
    await logModeration({ clubId: target.clubId, actorId: me.id, action: 'content_removed', targetType: 'post', targetId: target.id, details: target.body || '📷' });
  }
  res.status(204).end();
});

// PUT / DELETE — mettre ou retirer sa réaction ⚽
postsRouter.put('/:postId/reaction', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const target = await loadPost(req.params.postId);
  if (!target) {
    res.status(404).json({ error: 'Post introuvable.' });
    return;
  }
  if (!(await membership(me.id, target.clubId))) return forbidden(res);
  await db.insert(postReaction).values({ postId: target.id, userId: me.id }).onConflictDoNothing();
  res.status(204).end();
});

postsRouter.delete('/:postId/reaction', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  if (!isUuid(req.params.postId)) {
    res.status(404).json({ error: 'Post introuvable.' });
    return;
  }
  await db.delete(postReaction).where(and(eq(postReaction.postId, req.params.postId), eq(postReaction.userId, me.id)));
  res.status(204).end();
});

// GET — commentaires d'un post, du plus ancien au plus récent (lecture libre)
postsRouter.get('/:postId/comments', async (req, res) => {
  const target = await loadPost(req.params.postId);
  if (!target) {
    res.status(404).json({ error: 'Post introuvable.' });
    return;
  }
  const viewer = await optionalSession(req);
  const viewerId = viewer?.user.id ?? null;
  const viewerIsModerator = viewerId ? isActiveModerator(await membership(viewerId, target.clubId)) : false;
  const after = typeof req.query.after === 'string' ? new Date(req.query.after) : null;

  const rows = await db
    .select({
      id: postComment.id,
      body: postComment.body,
      createdAt: postComment.createdAt,
      author: { id: user.id, name: user.name, image: user.image },
    })
    .from(postComment)
    .innerJoin(user, eq(postComment.authorId, user.id))
    .where(
      and(
        eq(postComment.postId, target.id),
        isNull(postComment.deletedAt),
        after && !Number.isNaN(after.getTime()) ? gt(postComment.createdAt, after) : undefined,
      ),
    )
    .orderBy(postComment.createdAt)
    .limit(100);

  res.json(rows.map((c) => ({ ...c, canDelete: Boolean(viewerId && (c.author.id === viewerId || viewerIsModerator)) })));
});

// POST — commenter (membres du club uniquement)
postsRouter.post('/:postId/comments', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const target = await loadPost(req.params.postId);
  if (!target) {
    res.status(404).json({ error: 'Post introuvable.' });
    return;
  }
  const body = cleanBody((req.body ?? {}).body, COMMENT_MAX_LENGTH);
  if (!body) {
    res.status(400).json({ error: `Le commentaire doit contenir entre 1 et ${COMMENT_MAX_LENGTH} caractères.` });
    return;
  }
  const writer = await membership(me.id, target.clubId);
  if (!writer) return forbidden(res);
  if (rejectIfMuted(res, writer)) return;
  if (tooFast(`comment:${me.id}`, 5_000)) {
    res.status(429).json({ error: 'Attends quelques secondes avant de recommenter.' });
    return;
  }

  const [created] = await db
    .insert(postComment)
    .values({ postId: target.id, authorId: me.id, body })
    .returning({ id: postComment.id, createdAt: postComment.createdAt });
  res.status(201).json({
    id: created.id,
    body,
    createdAt: created.createdAt,
    author: { id: me.id, name: me.name, image: me.image ?? null },
    canDelete: true,
  });
});

// DELETE /api/posts/:postId/comments/:commentId — l'auteur ou un modérateur vérifié
postsRouter.delete('/:postId/comments/:commentId', requireAuth, async (req, res) => {
  const { user: me } = currentSession(res);
  const target = await loadPost(req.params.postId);
  if (!target || !isUuid(req.params.commentId)) {
    res.status(404).json({ error: 'Commentaire introuvable.' });
    return;
  }
  const [comment] = await db
    .select({ id: postComment.id, authorId: postComment.authorId, body: postComment.body })
    .from(postComment)
    .where(and(eq(postComment.id, req.params.commentId), eq(postComment.postId, target.id), isNull(postComment.deletedAt)))
    .limit(1);
  if (!comment) {
    res.status(404).json({ error: 'Commentaire introuvable.' });
    return;
  }
  if (comment.authorId !== me.id && !isActiveModerator(await membership(me.id, target.clubId))) {
    res.status(403).json({ error: 'Seul l’auteur ou un modérateur peut supprimer ce commentaire.' });
    return;
  }
  await db.update(postComment).set({ deletedAt: new Date() }).where(eq(postComment.id, comment.id));
  if (comment.authorId !== me.id) {
    await logModeration({ clubId: target.clubId, actorId: me.id, action: 'content_removed', targetType: 'comment', targetId: comment.id, details: comment.body });
  }
  res.status(204).end();
});
