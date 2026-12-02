// « J'y vais » sans compte : un prénom, rattaché à l'appareil par un jeton aléatoire (seul son hachage est en base).
import { createHash } from 'node:crypto';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { db } from '../db/client';
import { guestAttendance } from '../db/schema';

export const GUEST_TOKEN_HEADER = 'x-guest-token';

// Jeton choisi par l'app : 32 octets aléatoires en hexadécimal.
export function guestTokenHash(raw: unknown): string | null {
  return typeof raw === 'string' && /^[0-9a-f]{64}$/.test(raw) ? createHash('sha256').update(raw).digest('hex') : null;
}

// Prénom : 2 à 30 caractères, lettres (toutes écritures), espaces, tirets et apostrophes. Ni lien, ni numéro.
export function cleanFirstName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  const length = [...name].length;
  return length >= 2 && length <= 30 && /^\p{L}[\p{L}\p{M}'’ -]*$/u.test(name) ? name : null;
}

// On peut se déclarer jusqu'à 3 h après le coup d'envoi (comme « Je suis au stade »).
export function guestsOpen(kickoffAt: Date, now = new Date()): boolean {
  return now.getTime() <= kickoffAt.getTime() + 3 * 3_600_000;
}

// Anti-abus : nouveaux invités par adresse IP, en mémoire seulement. Large, car un opérateur mobile
// fait souvent sortir beaucoup d'abonnés par la même adresse.
const WINDOW_MS = 10 * 60_000;
export const GUESTS_PER_WINDOW = 30;
const recent = new Map<string, { since: number; count: number }>();

export function tooManyGuests(ip: string, now = Date.now()): boolean {
  if (recent.size > 5_000) for (const [key, r] of recent) if (now - r.since > WINDOW_MS) recent.delete(key);
  const r = recent.get(ip);
  if (!r || now - r.since > WINDOW_MS) {
    recent.set(ip, { since: now, count: 1 });
    return false;
  }
  r.count += 1;
  return r.count > GUESTS_PER_WINDOW;
}

export function resetGuestLimits(): void {
  recent.clear();
}

export async function guestsOf(matchId: string, clubId: string) {
  return db
    .select({ id: guestAttendance.id, firstName: guestAttendance.firstName })
    .from(guestAttendance)
    .where(and(eq(guestAttendance.matchId, matchId), eq(guestAttendance.clubId, clubId), isNull(guestAttendance.removedAt)))
    .orderBy(asc(guestAttendance.createdAt));
}

// L'invité de cet appareil pour ce match et ce club, s'il n'a pas été retiré.
export async function guestByToken(hash: string, matchId: string, clubId: string) {
  const [row] = await db
    .select({ firstName: guestAttendance.firstName })
    .from(guestAttendance)
    .where(and(eq(guestAttendance.tokenHash, hash), eq(guestAttendance.matchId, matchId), eq(guestAttendance.clubId, clubId), isNull(guestAttendance.removedAt)))
    .limit(1);
  return row ?? null;
}
