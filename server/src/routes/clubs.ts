import { Router } from 'express';
import { and, asc, eq, gte, ilike, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../db/client';
import { club, competition, match, stadium } from '../db/schema';

export const clubsRouter = Router();

// GET /api/clubs?q=marseille — recherche d'un club (onboarding, étape 3)
clubsRouter.get('/', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const rows = await db
    .select({ id: club.id, name: club.name, logoUrl: club.logoUrl, country: club.country })
    .from(club)
    .where(q ? ilike(club.name, `%${q}%`) : undefined)
    .orderBy(asc(club.name))
    .limit(20);
  res.json(rows);
});

// GET /api/clubs/:id/next-match — prochain match du club
clubsRouter.get('/:id/next-match', async (req, res) => {
  const clubId = req.params.id;
  const home = alias(club, 'home');
  const away = alias(club, 'away');

  const [next] = await db
    .select({
      id: match.id,
      kickoffAt: match.kickoffAt,
      status: match.status,
      round: match.round,
      homeScore: match.homeScore,
      awayScore: match.awayScore,
      competition: { name: competition.name, logoUrl: competition.logoUrl },
      home: { id: home.id, name: home.name, logoUrl: home.logoUrl },
      away: { id: away.id, name: away.name, logoUrl: away.logoUrl },
      stadium: { id: stadium.id, name: stadium.name, city: stadium.city },
    })
    .from(match)
    .innerJoin(competition, eq(match.competitionId, competition.id))
    .innerJoin(home, eq(match.homeClubId, home.id))
    .innerJoin(away, eq(match.awayClubId, away.id))
    .leftJoin(stadium, eq(match.stadiumId, stadium.id))
    .where(
      and(
        or(eq(match.homeClubId, clubId), eq(match.awayClubId, clubId)),
        // Inclut un match commencé il y a moins de 3 h (encore en cours)
        gte(match.kickoffAt, new Date(Date.now() - 3 * 60 * 60 * 1000)),
      ),
    )
    .orderBy(asc(match.kickoffAt))
    .limit(1);

  if (!next) {
    res.status(404).json({ error: 'Aucun match à venir pour ce club.' });
    return;
  }
  res.json(next);
});
