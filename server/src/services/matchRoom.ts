// Règles d'accès communes au salon d'un match (API REST et temps réel).
import { and, count, eq, or } from 'drizzle-orm';
import { db } from '../db/client';
import { attendance, clubMember, guestAttendance, match } from '../db/schema';
import { isAdminUser } from './admin';
import { activeGuest } from './guests';

// Le match, s'il oppose bien ce club (à domicile ou à l'extérieur).
export async function matchForClub(matchId: string, clubId: string) {
  const [row] = await db
    .select({ id: match.id, kickoffAt: match.kickoffAt, homeClubId: match.homeClubId, awayClubId: match.awayClubId })
    .from(match)
    .where(and(eq(match.id, matchId), or(eq(match.homeClubId, clubId), eq(match.awayClubId, clubId))))
    .limit(1);
  return row ?? null;
}

// Nombre public de supporters qui y vont : comptes et invités (ni retirés, ni déjà rattachés à un compte), pour ce club.
// Le chiffre exact : c'est l'app qui le masque sous un seuil, jamais de chiffre gonflé.
export async function goingCountOf(matchId: string, clubId: string): Promise<number> {
  const [[{ value: accounts }], [{ value: guests }]] = await Promise.all([
    db
      .select({ value: count() })
      .from(attendance)
      .where(and(eq(attendance.matchId, matchId), eq(attendance.clubId, clubId))),
    db
      .select({ value: count() })
      .from(guestAttendance)
      .where(and(eq(guestAttendance.matchId, matchId), eq(guestAttendance.clubId, clubId), activeGuest())),
  ]);
  return accounts + guests;
}

export interface Membership {
  role: 'fan' | 'moderator';
  verifiedUntil: Date | null;
  mutedUntil: Date | null;
}

// L'administrateur de FanTravel est membre et modérateur vérifié de tous les clubs,
// sans être inscrit dans aucun (les compteurs de supporters ne changent pas).
const ADMIN_MEMBERSHIP: Membership = { role: 'moderator', verifiedUntil: new Date('2999-12-31T00:00:00Z'), mutedUntil: null };

export async function membershipOf(userId: string, clubId: string): Promise<Membership | null> {
  const [row] = await db
    .select({ role: clubMember.role, verifiedUntil: clubMember.verifiedUntil, mutedUntil: clubMember.mutedUntil })
    .from(clubMember)
    .where(and(eq(clubMember.userId, userId), eq(clubMember.clubId, clubId)))
    .limit(1);
  if (row && isActiveModerator(row)) return row;
  if (await isAdminUser(userId)) return { ...ADMIN_MEMBERSHIP };
  return row ?? null;
}

export async function isMember(userId: string, clubId: string): Promise<boolean> {
  return Boolean(await membershipOf(userId, clubId));
}

// Modérateur = rôle « moderator » ET vérification encore valide.
export function isActiveModerator(m: { role: string; verifiedUntil: Date | null } | null, now = new Date()): boolean {
  return Boolean(m && m.role === 'moderator' && m.verifiedUntil && m.verifiedUntil.getTime() > now.getTime());
}

// Sourdine en cours : date de fin, sinon null.
export function activeMute(m: { mutedUntil: Date | null } | null, now = new Date()): Date | null {
  return m?.mutedUntil && m.mutedUntil.getTime() > now.getTime() ? m.mutedUntil : null;
}

// Réponse 403 « en sourdine » si besoin ; renvoie true si l'écriture est bloquée.
export function rejectIfMuted(res: { status: (code: number) => { json: (body: unknown) => unknown } }, m: { mutedUntil: Date | null } | null): boolean {
  const until = activeMute(m);
  if (!until) return false;
  res.status(403).json({ error: 'Un modérateur t’a mis en lecture seule pour le moment.', mutedUntil: until.toISOString() });
  return true;
}

// « Je suis au stade » n'a de sens que le jour du match : de 6 h avant à 3 h après le coup d'envoi.
export function isMatchDay(kickoffAt: Date, now = new Date()): boolean {
  const diff = now.getTime() - kickoffAt.getTime();
  return diff >= -6 * 3_600_000 && diff <= 3 * 3_600_000;
}
