// Fiche du déplacement : lecture, et contrôle de ce qu'un modérateur du club visiteur envoie.
import { and, eq } from 'drizzle-orm';
import { db } from '../db/client';
import { matchFollow, matchTrip } from '../db/schema';

export const AWAY_STATUSES = ['unknown', 'allowed', 'restricted', 'banned'] as const;
export type AwayStatus = (typeof AWAY_STATUSES)[number];

const LIMITS = { ticketInfo: 500, entrance: 120, transport: 1000, notes: 1000 } as const;
const MAX_TICKETS = 100_000;
const MAX_GATES_MINUTES = 360;

export async function tripOf(matchId: string) {
  const [row] = await db
    .select({
      awayStatus: matchTrip.awayStatus,
      ticketCount: matchTrip.ticketCount,
      ticketInfo: matchTrip.ticketInfo,
      entrance: matchTrip.entrance,
      gatesOpenMinutes: matchTrip.gatesOpenMinutes,
      transport: matchTrip.transport,
      notes: matchTrip.notes,
      sourceUrl: matchTrip.sourceUrl,
      expectedOn: matchTrip.expectedOn,
      updatedAt: matchTrip.updatedAt,
    })
    .from(matchTrip)
    .where(eq(matchTrip.matchId, matchId))
    .limit(1);
  return row ?? null;
}

export type Trip = NonNullable<Awaited<ReturnType<typeof tripOf>>>;

export async function followsTrip(userId: string, matchId: string): Promise<boolean> {
  const rows = await db
    .select({ matchId: matchFollow.matchId })
    .from(matchFollow)
    .where(and(eq(matchFollow.userId, userId), eq(matchFollow.matchId, matchId)));
  return rows.length > 0;
}

// Les fonctions ci-dessous renvoient undefined pour une valeur refusée, null pour un champ vide.
function text(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return undefined;
  const clean = value.replace(/\r\n?/g, '\n').trim();
  return clean.length > max ? undefined : clean || null;
}

function whole(value: unknown, max: number): number | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max ? value : undefined;
}

function day(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  // Le 31 février « déborde » sur mars : refusé.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : undefined;
}

// https seulement : l'adresse devient un lien cliquable (pas de javascript:, pas d'identifiants cachés).
export function officialUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 500) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && !url.username && !url.password && url.hostname.includes('.') ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function parseTrip(body: unknown) {
  const input = (body ?? {}) as Record<string, unknown>;
  const awayStatus = AWAY_STATUSES.find((s) => s === input.awayStatus);
  const sourceUrl = officialUrl(input.sourceUrl);
  const ticketCount = whole(input.ticketCount, MAX_TICKETS);
  const gatesOpenMinutes = whole(input.gatesOpenMinutes, MAX_GATES_MINUTES);
  const expectedOn = day(input.expectedOn);
  const ticketInfo = text(input.ticketInfo, LIMITS.ticketInfo);
  const entrance = text(input.entrance, LIMITS.entrance);
  const transport = text(input.transport, LIMITS.transport);
  const notes = text(input.notes, LIMITS.notes);
  if (
    !awayStatus ||
    !sourceUrl ||
    ticketCount === undefined ||
    gatesOpenMinutes === undefined ||
    expectedOn === undefined ||
    ticketInfo === undefined ||
    entrance === undefined ||
    transport === undefined ||
    notes === undefined
  ) {
    return null;
  }
  return { awayStatus, sourceUrl, ticketCount, gatesOpenMinutes, expectedOn, ticketInfo, entrance, transport, notes };
}
