// Règles d'accès communes au salon d'un match (API REST et temps réel).
import { and, eq, or } from 'drizzle-orm';
import { db } from '../db/client';
import { clubMember, match } from '../db/schema';

// Le match, s'il oppose bien ce club (à domicile ou à l'extérieur).
export async function matchForClub(matchId: string, clubId: string) {
  const [row] = await db
    .select({ id: match.id, kickoffAt: match.kickoffAt, homeClubId: match.homeClubId, awayClubId: match.awayClubId })
    .from(match)
    .where(and(eq(match.id, matchId), or(eq(match.homeClubId, clubId), eq(match.awayClubId, clubId))))
    .limit(1);
  return row ?? null;
}

export async function membershipOf(userId: string, clubId: string) {
  const [row] = await db
    .select({ role: clubMember.role, verifiedUntil: clubMember.verifiedUntil })
    .from(clubMember)
    .where(and(eq(clubMember.userId, userId), eq(clubMember.clubId, clubId)))
    .limit(1);
  return row ?? null;
}

export async function isMember(userId: string, clubId: string): Promise<boolean> {
  return Boolean(await membershipOf(userId, clubId));
}

// Modérateur = rôle « moderator » ET vérification encore valide.
export function isActiveModerator(m: { role: string; verifiedUntil: Date | null } | null, now = new Date()): boolean {
  return Boolean(m && m.role === 'moderator' && m.verifiedUntil && m.verifiedUntil.getTime() > now.getTime());
}

// « Je suis au stade » n'a de sens que le jour du match : de 6 h avant à 3 h après le coup d'envoi.
export function isMatchDay(kickoffAt: Date, now = new Date()): boolean {
  const diff = now.getTime() - kickoffAt.getTime();
  return diff >= -6 * 3_600_000 && diff <= 3 * 3_600_000;
}
