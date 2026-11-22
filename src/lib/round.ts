// Intitulés de tour fournis par Highlightly en anglais (« League Stage - 5 », « Round of 16 »…),
// rendus dans la langue de l'app. Un intitulé inconnu est affiché tel quel.
import type { Key } from '../i18n';

type T = (key: Key, vars?: Record<string, string | number>) => string;

export function formatRound(round: string, t: T): string {
  const r = round.trim();
  const matchday = r.match(/^(?:regular season|league stage|league phase|group stage|group [a-z0-9]+)\s*-\s*(\d+)$/i);
  if (matchday) return Number(matchday[1]) === 1 ? t('round.matchday1') : t('round.matchday', { n: Number(matchday[1]) });
  const qualifying = r.match(/^(\d+)(?:st|nd|rd|th) qualifying round$/i);
  if (qualifying) return t('round.qualifying', { n: Number(qualifying[1]) });
  const lower = r.toLowerCase();
  if (/^(knockout round )?play-?offs?$/.test(lower)) return t('round.playoffs');
  if (lower === 'round of 32') return t('round.r32');
  if (lower === 'round of 16') return t('round.r16');
  if (lower === 'quarter-finals' || lower === 'quarter finals') return t('round.quarter');
  if (lower === 'semi-finals' || lower === 'semi finals') return t('round.semi');
  if (lower === 'final') return t('round.final');
  return r;
}
