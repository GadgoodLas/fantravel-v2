// « Donner mon avis » : ouvert à tous (avec ou sans compte), limité contre les abus.
// Chaque avis est enregistré et envoyé par email à l'équipe (FEEDBACK_EMAIL, sinon ADMIN_EMAILS).
import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/client';
import { feedback, user } from '../db/schema';
import { optionalSession } from '../middleware/requireAuth';
import { inBackground } from '../services/background';
import { isEmailConfigured, sendEmail } from '../services/email';
import { isUuid } from '../utils/ids';

export const FEEDBACK_MIN = 5;
export const FEEDBACK_MAX = 2000;
const lastByKey = new Map<string, number>();

function recipients(): string[] {
  return (process.env.FEEDBACK_EMAIL ?? process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const feedbackRouter = Router();

// POST /api/feedback { message, context? }
feedbackRouter.post('/', async (req, res) => {
  const session = await optionalSession(req);
  const body = (req.body ?? {}) as { message?: unknown; context?: unknown };
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (message.length < FEEDBACK_MIN || message.length > FEEDBACK_MAX) {
    res.status(400).json({ error: `Ton message doit faire entre ${FEEDBACK_MIN} et ${FEEDBACK_MAX} caractères.` });
    return;
  }
  const context = typeof body.context === 'string' ? body.context.slice(0, 300) : null;
  const userAgent = String(req.headers['user-agent'] ?? '').slice(0, 300) || null;

  // Un avis toutes les 30 secondes par compte (ou par adresse IP sans compte).
  const key = session?.user.id ?? `ip:${req.ip}`;
  const now = Date.now();
  if (now - (lastByKey.get(key) ?? 0) < 30_000) {
    res.status(429).json({ error: 'Merci ! Attends quelques secondes avant d’envoyer un autre avis.' });
    return;
  }
  lastByKey.set(key, now);

  await db.insert(feedback).values({ userId: session?.user.id ?? null, message, context, userAgent });

  const to = recipients();
  if (to.length && isEmailConfigured()) {
    const who = session ? `${session.user.name || '—'} <${session.user.email}>` : 'Visiteur sans compte';
    inBackground('Email avis', () =>
      sendEmail({
        to: to[0],
        subject: `Avis FanTravel — ${message.slice(0, 60)}`,
        text: `${message}\n\n— ${who}\nContexte : ${context ?? '—'}\nAppareil : ${userAgent ?? '—'}`,
        html: `<p style="white-space:pre-wrap">${escapeHtml(message)}</p><hr><p>${escapeHtml(who)}<br>Contexte : ${escapeHtml(context ?? '—')}<br>Appareil : ${escapeHtml(userAgent ?? '—')}</p>`,
      }),
    );
  }
  res.status(201).json({ ok: true });
});

// Côté administrateur (monté sous /api/admin, déjà protégé).
export const adminFeedbackRouter = Router();

// GET /api/admin/feedback — les 100 derniers avis.
adminFeedbackRouter.get('/', async (_req, res) => {
  const rows = await db
    .select({
      id: feedback.id,
      message: feedback.message,
      context: feedback.context,
      userAgent: feedback.userAgent,
      createdAt: feedback.createdAt,
      handledAt: feedback.handledAt,
      user: { id: user.id, name: user.name, email: user.email },
    })
    .from(feedback)
    .leftJoin(user, eq(feedback.userId, user.id))
    .orderBy(desc(feedback.createdAt))
    .limit(100);
  res.json(rows.map((r) => ({ ...r, user: r.user?.id ? r.user : null })));
});

// POST /api/admin/feedback/:id/handled { handled: boolean }
adminFeedbackRouter.post('/:id/handled', async (req, res) => {
  const id = req.params.id;
  if (!isUuid(id)) {
    res.status(404).json({ error: 'Avis introuvable.' });
    return;
  }
  const handled = (req.body ?? {}).handled !== false;
  const updated = await db
    .update(feedback)
    .set({ handledAt: handled ? new Date() : null })
    .where(eq(feedback.id, id))
    .returning({ id: feedback.id });
  if (updated.length === 0) {
    res.status(404).json({ error: 'Avis introuvable.' });
    return;
  }
  res.status(204).end();
});
