// Intitulés de tour traduits (les textes viennent de Highlightly, en anglais).
import { describe, expect, it } from 'vitest';
import { formatRound } from '../../src/lib/round';

const t = (key: string, vars?: Record<string, string | number>) => `${key}${vars?.n !== undefined ? `:${vars.n}` : ''}`;

describe('intitulés de tour', () => {
  it('journées de phase de ligue ou de groupes', () => {
    expect(formatRound('League Stage - 5', t)).toBe('round.matchday:5');
    expect(formatRound('Regular season - 1', t)).toBe('round.matchday1');
    expect(formatRound('Group Stage - 3', t)).toBe('round.matchday:3');
  });
  it('tours à élimination directe et qualifications', () => {
    expect(formatRound('Round of 16', t)).toBe('round.r16');
    expect(formatRound('Quarter-finals', t)).toBe('round.quarter');
    expect(formatRound('Knockout Round Play-offs', t)).toBe('round.playoffs');
    expect(formatRound('2nd Qualifying Round', t)).toBe('round.qualifying:2');
    expect(formatRound('Final', t)).toBe('round.final');
  });
  it('un intitulé inconnu reste tel quel', () => {
    expect(formatRound('Preliminary Round', t)).toBe('Preliminary Round');
  });
});
