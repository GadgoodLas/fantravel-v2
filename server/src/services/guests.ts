// « J'y vais » sans compte : un prénom, rattaché à l'appareil par un jeton aléatoire (seul son hachage est en base).
import { createHash } from 'node:crypto';
import { and, asc, eq, gt, inArray, isNull, or } from 'drizzle-orm';
import { db } from '../db/client';
import { attendance, guestAttendance } from '../db/schema';
import { membershipOf } from './matchRoom';

export const GUEST_TOKEN_HEADER = 'x-guest-token';

// Jeton choisi par l'app : 32 octets aléatoires en hexadécimal.
export function guestTokenHash(raw: unknown): string | null {
  return typeof raw === 'string' && /^[0-9a-f]{64}$/.test(raw) ? createHash('sha256').update(raw).digest('hex') : null;
}

// Présence d'invité encore comptée : ni retirée par un modérateur, ni passée sur un compte.
export const activeGuest = () => and(isNull(guestAttendance.removedAt), isNull(guestAttendance.claimedAt));

// Passée sur un compte : plus comptée comme invité, prénom et code effacés.
export const claimedValues = () => ({ claimedAt: new Date(), firstName: '', claimCodeHash: null, claimExpiresAt: null });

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
    .where(and(eq(guestAttendance.matchId, matchId), eq(guestAttendance.clubId, clubId), activeGuest()))
    .orderBy(asc(guestAttendance.createdAt));
}

// L'invité de cet appareil pour ce match et ce club, s'il n'a pas été retiré (ou `claimed` : passé sur un compte).
export async function guestByToken(hash: string, matchId: string, clubId: string) {
  const [row] = await db
    .select({ firstName: guestAttendance.firstName, claimedAt: guestAttendance.claimedAt })
    .from(guestAttendance)
    .where(and(eq(guestAttendance.tokenHash, hash), eq(guestAttendance.matchId, matchId), eq(guestAttendance.clubId, clubId), isNull(guestAttendance.removedAt)))
    .limit(1);
  return { guest: row && !row.claimedAt ? { firstName: row.firstName } : null, claimed: Boolean(row?.claimedAt) };
}

// ---------- De l'invité au compte ----------

// Plus long que le lien de connexion (10 minutes), renouvelé à chaque demande de lien.
export const CLAIM_MINUTES = 30;
export const TOKENS_MAX = 20;

// Jetons valides d'une liste reçue, hachés ; vide si la liste est mal formée.
export function tokenHashes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, TOKENS_MAX).map(guestTokenHash).filter((h): h is string => h !== null);
}

// Avant l'envoi du lien de connexion : les présences de cet appareil pourront être reprises avec ce code.
export async function prepareClaim(hashes: string[], codeHash: string, now = new Date()): Promise<void> {
  if (!hashes.length) return;
  await db
    .update(guestAttendance)
    .set({ claimCodeHash: codeHash, claimExpiresAt: new Date(now.getTime() + CLAIM_MINUTES * 60_000) })
    .where(and(inArray(guestAttendance.tokenHash, hashes), activeGuest()));
}

// Passe sur le compte les présences de cet appareil (jetons) ou du lien de connexion (code).
// Chaque présence garde son match et son club ; si le compte n'est pas de ce club, elle reste en attente.
export async function claimGuests(userId: string, hashes: string[], codeHash: string | null, now = new Date()) {
  const wanted = or(
    hashes.length ? inArray(guestAttendance.tokenHash, hashes) : undefined,
    codeHash ? and(eq(guestAttendance.claimCodeHash, codeHash), gt(guestAttendance.claimExpiresAt, now)) : undefined,
  );
  const claimed: { matchId: string; clubId: string }[] = [];
  const pending: { matchId: string; clubId: string }[] = [];
  if (!wanted) return { claimed, pending };
  const candidates = await db.selectDistinct({ clubId: guestAttendance.clubId }).from(guestAttendance).where(and(wanted, activeGuest()));
  const allowed = new Set<string>();
  for (const { clubId } of candidates) if (await membershipOf(userId, clubId)) allowed.add(clubId);

  await db.transaction(async (tx) => {
    // Verrou : deux rattachements simultanés ne prennent pas la même présence.
    const rows = await tx
      .select({ id: guestAttendance.id, matchId: guestAttendance.matchId, clubId: guestAttendance.clubId })
      .from(guestAttendance)
      .where(and(wanted, activeGuest()))
      .for('update');
    for (const { id, matchId, clubId } of rows) {
      if (!allowed.has(clubId)) {
        pending.push({ matchId, clubId });
        continue;
      }
      await tx.insert(attendance).values({ userId, matchId, clubId, status: 'going' }).onConflictDoNothing();
      await tx.update(guestAttendance).set(claimedValues()).where(eq(guestAttendance.id, id));
      claimed.push({ matchId, clubId });
    }
  });
  return { claimed, pending };
}
