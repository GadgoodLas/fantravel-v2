// Import des compétitions continentales depuis Highlightly (plan gratuit BASIC).
//
//   npm run import
//
// Coût : 1 requête par compétition pour la saison, puis 1 par page de 100
// matchs, soit ≈ 25 requêtes pour les 7 coupes (quota gratuit : 100 par jour).
// Relancer l'import met à jour les matchs existants sans créer de doublons.
import 'dotenv/config';
import { sql } from 'drizzle-orm';
import { db, pool } from '../src/db/client';
import { club, competition, match } from '../src/db/schema';

type Region = 'europe' | 'africa' | 'south_america';

// Identifiants Highlightly relevés avec `npm run probe:highlightly`.
const COMPETITIONS: { id: number; name: string; region: Region }[] = [
  { id: 2486, name: 'UEFA Champions League', region: 'europe' },
  { id: 3337, name: 'UEFA Europa League', region: 'europe' },
  { id: 722432, name: 'UEFA Europa Conference League', region: 'europe' },
  { id: 10996, name: 'CAF Champions League', region: 'africa' },
  { id: 17804, name: 'CAF Confederation Cup', region: 'africa' },
  { id: 11847, name: 'CONMEBOL Libertadores', region: 'south_america' },
  { id: 10145, name: 'CONMEBOL Sudamericana', region: 'south_america' },
];

const BASE_URL = 'https://soccer.highlightly.net';
const PAGE_SIZE = 100;
const PAUSE_MS = 1_000; // politesse entre deux appels

// ---------- Types minimaux des réponses Highlightly ----------

interface Envelope<T> {
  data: T[];
  pagination?: { totalCount: number; offset: number; limit: number };
  plan?: { tier: string; message?: string };
}

interface LeagueItem {
  id: number;
  name: string;
  logo?: string;
  seasons?: { season: number }[];
}

interface TeamRef {
  id: number;
  name: string;
  logo?: string;
}

interface MatchItem {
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

// ---------- Appels API ----------

const apiKey = process.env.HIGHLIGHTLY_API_KEY;
if (!apiKey) {
  console.error('HIGHLIGHTLY_API_KEY manquante dans .env (clé gratuite sur highlightly.net).');
  process.exit(1);
}

let requestCount = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function apiGet<T>(path: string, params: Record<string, string | number>): Promise<Envelope<T>> {
  if (requestCount > 0) await sleep(PAUSE_MS);
  requestCount++;

  const url = new URL(path, BASE_URL);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));

  const res = await fetch(url, { headers: { 'x-rapidapi-key': apiKey! } });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url.pathname}${url.search} : ${text.slice(0, 300)}`);
  return JSON.parse(text) as Envelope<T>;
}

// Le score peut arriver sous forme de texte (« 2 - 1 ») ou d'objet ; null avant le coup d'envoi.
function parseScore(current: unknown): { home: number | null; away: number | null } {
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

// ---------- Écriture en base ----------

async function upsertClub(team: TeamRef): Promise<string> {
  const [row] = await db
    .insert(club)
    .values({ externalId: team.id, name: team.name, logoUrl: team.logo ?? null })
    .onConflictDoUpdate({
      target: club.externalId,
      set: { name: team.name, logoUrl: sql`coalesce(excluded.logo_url, ${club.logoUrl})` },
    })
    .returning({ id: club.id });
  return row.id;
}

async function importCompetition(def: (typeof COMPETITIONS)[number]) {
  // Saison la plus récente proposée pour cette compétition
  const leagues = await apiGet<LeagueItem>('/leagues', { leagueName: def.name });
  const league = leagues.data.find((l) => l.id === def.id) ?? leagues.data[0];
  if (!league) {
    console.warn(`⚠ ${def.name} : introuvable, ignorée.`);
    return;
  }
  const season = Math.max(...(league.seasons ?? []).map((s) => s.season));
  if (!Number.isFinite(season)) {
    console.warn(`⚠ ${def.name} : aucune saison disponible, ignorée.`);
    return;
  }

  const [comp] = await db
    .insert(competition)
    .values({ externalId: league.id, name: league.name, logoUrl: league.logo ?? null, region: def.region, season })
    .onConflictDoUpdate({
      target: competition.externalId,
      set: { name: league.name, logoUrl: league.logo ?? null, season },
    })
    .returning({ id: competition.id });

  // Tous les matchs de la saison, page par page
  let offset = 0;
  let imported = 0;
  for (;;) {
    const page = await apiGet<MatchItem>('/matches', { leagueId: league.id, season, limit: PAGE_SIZE, offset });
    for (const m of page.data) {
      const homeClubId = await upsertClub(m.homeTeam);
      const awayClubId = await upsertClub(m.awayTeam);
      const score = parseScore(m.state?.score?.current);

      const values = {
        competitionId: comp.id,
        homeClubId,
        awayClubId,
        kickoffAt: new Date(m.date),
        status: m.state?.description ?? 'Unknown',
        round: m.round ?? null,
        homeScore: score.home,
        awayScore: score.away,
        updatedAt: new Date(),
      };
      await db
        .insert(match)
        .values({ externalId: m.id, ...values })
        .onConflictDoUpdate({ target: match.externalId, set: values });
      imported++;
    }

    offset += PAGE_SIZE;
    const total = page.pagination?.totalCount ?? 0;
    if (page.data.length === 0 || offset >= total) break;
  }

  console.log(`✔ ${league.name} ${season} : ${imported} matchs`);
}

async function main() {
  console.log(`Import de ${COMPETITIONS.length} compétitions depuis Highlightly…`);
  let failures = 0;
  for (const def of COMPETITIONS) {
    try {
      await importCompetition(def);
    } catch (err) {
      failures++;
      console.error(`✖ ${def.name} : ${(err as Error).message}`);
    }
  }
  // Ménage : compétitions restées sans match (ex. ancien essai avec une autre source)
  await db.delete(competition).where(sql`${competition.id} not in (select ${match.competitionId} from ${match})`);
  console.log(`Terminé : ${requestCount} requêtes utilisées, ${failures} échec(s).`);
  await pool.end();
  if (failures > 0) process.exitCode = 1;
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
