// Mode « jour de match » : de 12 h avant le coup d'envoi à 3 h après, l'onglet Match montre l'étape suivante.
export type MatchDayStep = 'meetup' | 'stadium' | 'live' | null;

const BEFORE = 12 * 3_600_000;
const AFTER = 3 * 3_600_000;

export function matchDayStep(now: number, kickoffAt: string, meetAt: string | null): MatchDayStep {
  const kickoff = new Date(kickoffAt).getTime();
  if (now < kickoff - BEFORE || now > kickoff + AFTER) return null;
  if (now >= kickoff) return 'live';
  // Rendez-vous à venir (ou commencé depuis moins de 30 min) : c'est l'étape suivante.
  if (meetAt && now < new Date(meetAt).getTime() + 30 * 60_000) return 'meetup';
  return 'stadium';
}

export function mapsUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

// « 2 h 05 », « 45 min »
export function untilText(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}
