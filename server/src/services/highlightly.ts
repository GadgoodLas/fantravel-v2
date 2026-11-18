// Client Highlightly partagé (import quotidien et scores en direct).
// Chaque requête est comptée en base, par jour UTC : le quota gratuit est de 100 requêtes par jour.
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { apiUsage } from '../db/schema';

export const BASE_URL = 'https://soccer.highlightly.net';
export const DAILY_LIMIT = 100;
const PROVIDER = 'highlightly';

export interface Envelope<T> {
  data: T[];
  pagination?: { totalCount: number; offset: number; limit: number };
  plan?: { tier: string; message?: string };
}

export interface TeamRef {
  id: number;
  name: string;
  logo?: string;
}

export interface MatchItem {
  id: number;
  round?: string | null;
  date: string;
  homeTeam: TeamRef;
  awayTeam: TeamRef;
  state?: {
    description?: string;
    score?: { current?: unknown };
  };
}

export function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export async function usedToday(now = new Date()): Promise<number> {
  const [row] = await db
    .select({ requests: apiUsage.requests })
    .from(apiUsage)
    .where(and(eq(apiUsage.provider, PROVIDER), eq(apiUsage.day, utcDay(now))));
  return row?.requests ?? 0;
}

async function countRequest(now = new Date()): Promise<void> {
  await db
    .insert(apiUsage)
    .values({ provider: PROVIDER, day: utcDay(now), requests: 1 })
    .onConflictDoUpdate({ target: [apiUsage.provider, apiUsage.day], set: { requests: sql`${apiUsage.requests} + 1` } });
}

export async function highlightlyGet<T>(path: string, params: Record<string, string | number>): Promise<Envelope<T>> {
  const apiKey = process.env.HIGHLIGHTLY_API_KEY?.trim();
  if (!apiKey) throw new Error('HIGHLIGHTLY_API_KEY manquante.');
  const url = new URL(path, BASE_URL);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));

  await countRequest();
  const res = await fetch(url, { headers: { 'x-rapidapi-key': apiKey } });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url.pathname}${url.search} : ${text.slice(0, 300)}`);
  return JSON.parse(text) as Envelope<T>;
}

// Le score peut arriver sous forme de texte (« 2 - 1 ») ou d'objet ; null avant le coup d'envoi.
export function parseScore(current: unknown): { home: number | null; away: number | null } {
  if (typeof current === 'string') {
    const m = current.match(/(\d+)\s*[-–:]\s*(\d+)/);
    if (m) return { home: Number(m[1]), away: Number(m[2]) };
  }
  if (current && typeof current === 'object') {
    const o = current as Record<string, unknown>;
    const home = Number(o.home ?? o.homeTeam);
    const away = Number(o.away ?? o.awayTeam);
    if (Number.isFinite(home) && Number.isFinite(away)) return { home, away };
  }
  return { home: null, away: null };
}
