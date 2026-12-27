import { Router } from 'express';
import { and, asc, count, eq, gt, gte, ilike, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../db/client';
import { club, clubMember, competition, match, matchTrip, stadium } from '../db/schema';
import { goingCountOf } from '../services/matchRoom';
import { isUuid } from '../utils/ids';

export const clubsRouter = Router();

// GET /api/clubs?q=marseille — recherche d'un club (onboarding)
clubsRouter.get('/', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
  const rows = await db
    .select({ id: club.id, name: club.name, logoUrl: club.logoUrl, country: club.country })
    .from(club)
    .where(q ? ilike(club.name, `%${q}%`) : undefined)
    .orderBy(asc(club.name))
    .limit(20);
  res.json(rows);
});

// GET /api/clubs/:id — fiche du club + nombre de supporters inscrits
clubsRouter.get('/:id', async (req, res) => {
  const clubId = req.params.id;
  if (!isUuid(clubId)) {
    res.status(404).json({ error: 'Club introuvable.' });
    return;
  }

  const [row] = await db
    .select({
      id: club.id,
      name: club.name,
      shortName: club.shortName,
      logoUrl: club.logoUrl,
      country: club.country,
      stadium: { id: stadium.id, name: stadium.name, city: stadium.city },
    })
    .from(club)
    .leftJoin(stadium, eq(club.stadiumId, stadium.id))
    .where(eq(club.id, clubId))
    .limit(1);

  if (!row) {
    res.status(404).json({ error: 'Club introuvable.' });
    return;
  }

  const [{ value: memberCount }] = await db
    .select({ value: count() })
    .from(clubMember)
    .where(eq(clubMember.clubId, clubId));

  // Au moins un modérateur vérifié en cours de validité (l'admin ne compte pas) : sinon l'app invite à le devenir.
  const [{ value: moderatorCount }] = await db
    .select({ value: count() })
    .from(clubMember)
    .where(and(eq(clubMember.clubId, clubId), eq(clubMember.role, 'moderator'), gt(clubMember.verifiedUntil, new Date())));

  res.json({ ...row, stadium: row.stadium?.id ? row.stadium : null, memberCount, hasModerator: moderatorCount > 0 });
});

// GET /api/clubs/:id/next-match — prochain match du club, avec le nombre public de supporters de ce club qui y vont
clubsRouter.get('/:id/next-match', async (req, res) => {
  const clubId = req.params.id;
  if (!isUuid(clubId)) {
    res.status(404).json({ error: 'Club introuvable.' });
    return;
  }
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
      // Déplacement autorisé, limité ou interdit aux visiteurs (null : pas encore de fiche).
      awayStatus: matchTrip.awayStatus,
    })
    .from(match)
    .innerJoin(competition, eq(match.competitionId, competition.id))
    .innerJoin(home, eq(match.homeClubId, home.id))
    .innerJoin(away, eq(match.awayClubId, away.id))
    .leftJoin(stadium, eq(match.stadiumId, stadium.id))
    .leftJoin(matchTrip, eq(matchTrip.matchId, match.id))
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
  res.json({ ...next, stadium: next.stadium?.id ? next.stadium : null, goingCount: await goingCountOf(next.id, clubId) });
});
