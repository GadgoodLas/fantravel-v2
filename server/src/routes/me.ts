import { Router } from 'express';
import { and, eq, ne } from 'drizzle-orm';
import { db } from '../db/client';
import { club, clubMember, user as userTable } from '../db/schema';
import { currentSession, requireAuth } from '../middleware/requireAuth';
import { isUuid } from '../utils/ids';

export const meRouter = Router();

meRouter.use(requireAuth);

const LOCALES = ['fr', 'en'] as const;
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
    })
    .from(clubMember)
    .innerJoin(club, eq(clubMember.clubId, club.id))
    .where(eq(clubMember.userId, userId));

  return { ...u, clubs };
}

// GET /api/me — profil minimal + club(s) de l'utilisateur
meRouter.get('/', async (_req, res) => {
  const { user } = currentSession(res);
  res.json(await loadProfile(user.id));
});

// PATCH /api/me — langue et ville
meRouter.patch('/', async (req, res) => {
  const { user } = currentSession(res);
  const body = (req.body ?? {}) as { locale?: unknown; homeCity?: unknown };
  const changes: { locale?: Locale; homeCity?: string | null; updatedAt: Date } = { updatedAt: new Date() };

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
