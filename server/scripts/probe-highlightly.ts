// Test de Highlightly (plan gratuit) : la saison en cours des coupes
// continentales est-elle accessible ?
//
//   npm run probe:highlightly
//
// Coût : ~3 requêtes par compétition (≈ 21 sur 100 par jour). N'écrit rien en base.
import 'dotenv/config';

const BASE_URL = 'https://soccer.highlightly.net';
const NAMES = [
  'UEFA Champions League',
  'UEFA Europa League',
  'UEFA Europa Conference League',
  'CAF Champions League',
  'CAF Confederation Cup',
  'CONMEBOL Libertadores',
  'CONMEBOL Sudamericana',
];
const SEASONS_TO_TRY = [2026, 2025];

const apiKey = process.env.HIGHLIGHTLY_API_KEY;
if (!apiKey) {
  console.error('HIGHLIGHTLY_API_KEY manquante dans .env (clé gratuite sur highlightly.net).');
  process.exit(1);
}

interface Envelope<T> {
  data: T[];
  pagination?: { totalCount: number };
  plan?: { tier: string; message?: string };
}

let calls = 0;
async function get<T>(path: string, params: Record<string, string | number>): Promise<Envelope<T>> {
  calls++;
  const url = new URL(path, BASE_URL);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const res = await fetch(url, { headers: { 'x-rapidapi-key': apiKey! } });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url.pathname}${url.search} : ${text.slice(0, 300)}`);
  return JSON.parse(text) as Envelope<T>;
}

interface League {
  id: number;
  name: string;
  country?: { name?: string };
  seasons?: { season: number }[];
}
interface Match {
  date: string;
  homeTeam: { name: string };
  awayTeam: { name: string };
  state?: { description?: string };
}

async function main() {
  let planShown = false;
  for (const name of NAMES) {
    try {
      const leagues = await get<League>('/leagues', { leagueName: name });
      if (!planShown && leagues.plan) {
        console.log(`Plan : ${leagues.plan.tier}${leagues.plan.message ? ` — ${leagues.plan.message}` : ''}\n`);
        planShown = true;
      }
      const league = leagues.data[0];
      if (!league) {
        console.log(`✖ ${name} : introuvable sous ce nom`);
        continue;
      }
      const seasons = (league.seasons ?? []).map((s) => s.season).sort((a, b) => b - a);
      console.log(`• ${league.name} (id ${league.id}, ${league.country?.name ?? '?'}) — saisons : ${seasons.slice(0, 4).join(', ') || 'aucune'}`);

      for (const season of SEASONS_TO_TRY) {
        const matches = await get<Match>('/matches', { leagueId: league.id, season, limit: 100 });
        const total = matches.pagination?.totalCount ?? matches.data.length;
        const upcoming = matches.data
          .filter((m) => new Date(m.date).getTime() > Date.now())
          .sort((a, b) => a.date.localeCompare(b.date))[0];
        const note = matches.plan?.message ? ` [${matches.plan.message}]` : '';
        console.log(
          `    ${season} : ${total} matchs` +
            (upcoming ? ` — prochain : ${upcoming.homeTeam.name} – ${upcoming.awayTeam.name} le ${upcoming.date.slice(0, 10)}` : '') +
            note,
        );
      }
    } catch (err) {
      console.log(`✖ ${name} : ${(err as Error).message}`);
    }
  }
  console.log(`\n${calls} requêtes utilisées.`);
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exitCode = 1;
});
