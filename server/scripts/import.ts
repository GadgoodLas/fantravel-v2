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
import { highlightlyGet, parseScore, type MatchItem, type TeamRef } from '../src/services/highlightly';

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

const PAUSE_MS = 1_000; // politesse entre deux appels
const PAGE_SIZE = 100;

interface LeagueItem {
  id: number;
  name: string;
  logo?: string;
  seasons?: { season: number }[];
}

if (!process.env.HIGHLIGHTLY_API_KEY) {
  console.error('HIGHLIGHTLY_API_KEY manquante dans .env (clé gratuite sur highlightly.net).');
  process.exit(1);
}

let requestCount = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Chaque requête est comptée en base (quota partagé avec les scores en direct).
async function apiGet<T>(path: string, params: Record<string, string | number>) {
  if (requestCount > 0) await sleep(PAUSE_MS);
  requestCount++;
  return highlightlyGet<T>(path, params);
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
