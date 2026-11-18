// Scores en direct, pendant les matchs suivis par au moins un membre de FanTravel.
//
// - Une requête Highlightly par coupe et par jour couvre tous ses matchs simultanés.
// - Le quota (100 requêtes par jour, import compris) est compté en base : le rythme s'adapte
//   au budget restant, entre 3 et 20 minutes, et tout s'arrête avant la limite.
// - Chaque changement (score, statut) est envoyé en direct aux salons des deux clubs.
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { clubMember, competition, match } from '../db/schema';
import { emitToRoom } from '../realtime';
import { DAILY_LIMIT, highlightlyGet, parseScore, usedToday, utcDay, type MatchItem } from './highlightly';

const MINUTE = 60_000;
// Fenêtre de suivi d'un match : de peu avant le coup d'envoi à la fin probable (prolongations comprises).
export const WATCH_BEFORE_MIN = 5;
export const WATCH_AFTER_MIN = 150;
// Requêtes gardées en réserve pour l'import du lendemain matin et les imprévus.
export const LIVE_BUDGET = DAILY_LIMIT - 10;
export const MIN_INTERVAL_MIN = 3;
export const MAX_INTERVAL_MIN = 20;

const FINISHED = new Set(['Finished', 'Finished after penalties', 'Finished after extra time', 'Postponed', 'Cancelled', 'Awarded']);

export interface PollGroup {
  key: string; // `${leagueExternalId}:${day}`
  leagueId: number;
  day: string;
  // Fin de la fenêtre de suivi du dernier match du groupe.
  watchUntil: Date;
}

// Intervalle (en minutes) pour que le budget restant tienne jusqu'à la fin des matchs en cours.
export function pollInterval(groups: PollGroup[], now: Date, remaining: number): number | null {
  if (remaining <= 0 || groups.length === 0) return null;
  const groupMinutes = groups.reduce((sum, g) => sum + Math.max(0, (g.watchUntil.getTime() - now.getTime()) / MINUTE), 0);
  const needed = Math.ceil(groupMinutes / remaining);
  return Math.min(MAX_INTERVAL_MIN, Math.max(MIN_INTERVAL_MIN, needed));
}

// Groupes (coupe × jour) à interroger maintenant : matchs suivis, dans leur fenêtre, pas encore terminés.
export async function liveGroups(now = new Date()): Promise<PollGroup[]> {
  const followed = sql`exists (select 1 from ${clubMember} where ${clubMember.clubId} in (${match.homeClubId}, ${match.awayClubId}))`;
  const rows = await db
    .select({ leagueId: competition.externalId, kickoffAt: match.kickoffAt, status: match.status })
    .from(match)
    .innerJoin(competition, eq(match.competitionId, competition.id))
    .where(
      and(
        gte(match.kickoffAt, new Date(now.getTime() - WATCH_AFTER_MIN * MINUTE)),
        lte(match.kickoffAt, new Date(now.getTime() + WATCH_BEFORE_MIN * MINUTE)),
        followed,
      ),
    );

  const groups = new Map<string, PollGroup>();
  for (const r of rows) {
    if (FINISHED.has(r.status)) continue;
    const day = utcDay(r.kickoffAt);
    const key = `${r.leagueId}:${day}`;
    const watchUntil = new Date(r.kickoffAt.getTime() + WATCH_AFTER_MIN * MINUTE);
    const g = groups.get(key);
    if (!g) groups.set(key, { key, leagueId: r.leagueId, day, watchUntil });
    else if (watchUntil > g.watchUntil) g.watchUntil = watchUntil;
  }
  return [...groups.values()];
}

// Applique les scores reçus ; renvoie les matchs qui ont changé.
async function applyResults(items: MatchItem[]) {
  if (items.length === 0) return [];
  const existing = await db
    .select({ id: match.id, externalId: match.externalId, status: match.status, homeScore: match.homeScore, awayScore: match.awayScore, homeClubId: match.homeClubId, awayClubId: match.awayClubId })
    .from(match)
    .where(inArray(match.externalId, items.map((i) => i.id)));
  const byExternal = new Map(existing.map((m) => [m.externalId, m]));

  const changed = [];
  for (const item of items) {
    const current = byExternal.get(item.id);
    if (!current) continue;
    const status = item.state?.description ?? current.status;
    const score = parseScore(item.state?.score?.current);
    const homeScore = score.home ?? current.homeScore;
    const awayScore = score.away ?? current.awayScore;
    if (status === current.status && homeScore === current.homeScore && awayScore === current.awayScore) continue;

    await db.update(match).set({ status, homeScore, awayScore, updatedAt: new Date() }).where(eq(match.id, current.id));
    changed.push({ ...current, status, homeScore, awayScore });
  }
  return changed;
}

const lastPolled = new Map<string, number>();

// Un passage : interroge les groupes dont c'est le tour. Renvoie le nombre de requêtes envoyées.
export async function runLiveScores(now = new Date()): Promise<number> {
  if (!process.env.HIGHLIGHTLY_API_KEY) return 0;
  const groups = await liveGroups(now);
  const remaining = LIVE_BUDGET - (await usedToday(now));
  const interval = pollInterval(groups, now, remaining);
  if (interval === null) return 0;

  let sent = 0;
  for (const g of groups) {
    if (sent >= remaining) break;
    const last = lastPolled.get(g.key) ?? 0;
    if (now.getTime() - last < interval * MINUTE) continue;
    lastPolled.set(g.key, now.getTime());
    sent++;
    try {
      const page = await highlightlyGet<MatchItem>('/matches', { leagueId: g.leagueId, date: g.day, timezone: 'Etc/UTC', limit: 100 });
      for (const m of await applyResults(page.data)) {
        const payload = { id: m.id, status: m.status, homeScore: m.homeScore, awayScore: m.awayScore };
        emitToRoom(m.id, m.homeClubId, 'match:update', payload);
        emitToRoom(m.id, m.awayClubId, 'match:update', payload);
      }
    } catch (err) {
      console.error(`Scores en direct (${g.key}) :`, (err as Error).message);
    }
  }
  return sent;
}

// Pour les tests.
export function resetLiveScores(): void {
  lastPolled.clear();
}

let timer: NodeJS.Timeout | null = null;

export function startLiveScores(): void {
  if (timer) return;
  timer = setInterval(() => {
    runLiveScores().catch((err) => console.error('Scores en direct :', err));
  }, MINUTE);
  timer.unref();
}
