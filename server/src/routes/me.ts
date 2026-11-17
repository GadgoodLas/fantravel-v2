import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/client';
import { club, clubMember } from '../db/schema';
import { currentSession, requireAuth } from '../middleware/requireAuth';

export const meRouter = Router();

meRouter.use(requireAuth);

// GET /api/me — profil minimal + clubs dont l'utilisateur est membre
meRouter.get('/', async (_req, res) => {
  const { user } = currentSession(res);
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
    .where(eq(clubMember.userId, user.id));

  res.json({
    id: user.id,
    name: user.name,
    email: user.email,
    image: user.image ?? null,
    homeCity: user.homeCity ?? null,
    locale: user.locale ?? 'fr',
    clubs,
  });
});
