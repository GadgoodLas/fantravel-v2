// Mode jour de match : quelle est l'étape suivante pour le supporter ?
import { describe, expect, it } from 'vitest';
import { matchDayStep, untilText } from '../../src/lib/matchDay';

const kickoff = '2026-11-24T20:00:00.000Z';
const meetAt = '2026-11-24T18:00:00.000Z';
const at = (iso: string) => new Date(iso).getTime();

describe('mode jour de match', () => {
  it('ne s’affiche que de 12 h avant à 3 h après le coup d’envoi', () => {
    expect(matchDayStep(at('2026-11-24T07:59:00Z'), kickoff, meetAt)).toBeNull();
    expect(matchDayStep(at('2026-11-24T08:00:00Z'), kickoff, meetAt)).toBe('meetup');
    expect(matchDayStep(at('2026-11-24T23:01:00Z'), kickoff, meetAt)).toBeNull();
  });

  it('rendez-vous, puis stade, puis match en cours', () => {
    expect(matchDayStep(at('2026-11-24T18:20:00Z'), kickoff, meetAt)).toBe('meetup');
    expect(matchDayStep(at('2026-11-24T18:31:00Z'), kickoff, meetAt)).toBe('stadium');
    expect(matchDayStep(at('2026-11-24T15:00:00Z'), kickoff, null)).toBe('stadium');
    expect(matchDayStep(at('2026-11-24T20:10:00Z'), kickoff, meetAt)).toBe('live');
  });

  it('écrit le temps restant', () => {
    expect(untilText(125 * 60_000)).toBe('2 h 05');
    expect(untilText(45 * 60_000)).toBe('45 min');
    expect(untilText(-5)).toBe('0 min');
  });
});
