// Scores en direct, sur une vraie base, avec une fausse API Highlightly.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/db/client';
import { apiUsage, competition, match } from '../../src/db/schema';
import { usedToday, utcDay } from '../../src/services/highlightly';
import { LIVE_BUDGET, resetLiveScores, runLiveScores } from '../../src/services/liveScores';
import { createClub, createMatch, createUser, join } from './fixtures';

const fetchMock = vi.fn();

beforeEach(() => {
  process.env.HIGHLIGHTLY_API_KEY = 'cle-de-test';
  resetLiveScores();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

async function liveMatch({ followed = true, minutesAgo = 30, status = 'First half' } = {}) {
  const home = await createClub('Domicile');
  const away = await createClub('Extérieur');
  if (followed) await join(await createUser('Fan'), home);
  const matchId = await createMatch(home, away, new Date(Date.now() - minutesAgo * 60_000));
  await db.update(match).set({ status, homeScore: 0, awayScore: 0 }).where(eq(match.id, matchId));
  const [row] = await db
    .select({ externalId: match.externalId, leagueId: competition.externalId })
    .from(match)
    .innerJoin(competition, eq(match.competitionId, competition.id))
    .where(eq(match.id, matchId));
  return { matchId, ...row };
}

function respondWith(items: { id: number; description: string; score: string }[]) {
  const body = JSON.stringify({
    data: items.map((i) => ({ id: i.id, date: '', homeTeam: { id: 1, name: 'a' }, awayTeam: { id: 2, name: 'b' }, state: { description: i.description, score: { current: i.score } } })),
  });
  fetchMock.mockImplementation(async () => new Response(body, { status: 200 }));
}

describe('scores en direct (intégration)', () => {
  it('met à jour le score d’un match suivi et compte la requête', async () => {
    const m = await liveMatch();
    respondWith([{ id: m.externalId, description: 'Second half', score: '2 - 1' }]);

    expect(await runLiveScores()).toBe(1);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe('/matches');
    expect(url.searchParams.get('leagueId')).toBe(String(m.leagueId));
    expect(url.searchParams.get('date')).toBe(utcDay(new Date(Date.now() - 30 * 60_000)));

    const [row] = await db.select().from(match).where(eq(match.id, m.matchId));
    expect(row).toMatchObject({ status: 'Second half', homeScore: 2, awayScore: 1 });
    expect(await usedToday()).toBe(1);
  });

  it('respecte l’intervalle : pas de deuxième requête la minute suivante', async () => {
    const m = await liveMatch();
    respondWith([{ id: m.externalId, description: 'First half', score: '0 - 0' }]);
    expect(await runLiveScores()).toBe(1);
    expect(await runLiveScores(new Date(Date.now() + 60_000))).toBe(0);
    expect(await runLiveScores(new Date(Date.now() + 4 * 60_000))).toBe(1);
  });

  it('ignore les matchs que personne ne suit, ceux terminés et ceux hors fenêtre', async () => {
    await liveMatch({ followed: false });
    await liveMatch({ status: 'Finished' });
    await liveMatch({ minutesAgo: 200 });
    expect(await runLiveScores()).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('s’arrête quand le budget du jour est atteint', async () => {
    await liveMatch();
    await db.insert(apiUsage).values({ provider: 'highlightly', day: utcDay(), requests: LIVE_BUDGET });
    expect(await runLiveScores()).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
