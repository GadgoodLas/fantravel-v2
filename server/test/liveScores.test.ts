// Rythme du suivi en direct : le budget restant doit tenir jusqu'à la fin des matchs.
import { describe, expect, it } from 'vitest';
import { MAX_INTERVAL_MIN, MIN_INTERVAL_MIN, pollInterval, type PollGroup } from '../src/services/liveScores';

const now = new Date(Date.UTC(2026, 10, 25, 20, 0));
const group = (key: string, minutesLeft: number): PollGroup => ({
  key,
  leagueId: 1,
  day: '2026-11-25',
  watchUntil: new Date(now.getTime() + minutesLeft * 60_000),
});

describe('pollInterval', () => {
  it('rien à suivre ou plus de budget : pas de requête', () => {
    expect(pollInterval([], now, 50)).toBeNull();
    expect(pollInterval([group('a', 100)], now, 0)).toBeNull();
  });

  it('budget large : au plus vite (3 min)', () => {
    expect(pollInterval([group('a', 120)], now, 80)).toBe(MIN_INTERVAL_MIN);
  });

  it('plusieurs coupes en même temps : on ralentit pour tenir', () => {
    // 3 coupes × 150 min restantes = 450 min ; 50 requêtes → une toutes les 9 min
    expect(pollInterval([group('a', 150), group('b', 150), group('c', 150)], now, 50)).toBe(9);
  });

  it('budget presque épuisé : jamais plus lent que 20 min', () => {
    expect(pollInterval([group('a', 150), group('b', 150)], now, 2)).toBe(MAX_INTERVAL_MIN);
  });
});
