// Client HTTP minimal : l'app ne parle qu'à notre serveur, jamais à l'API foot.

export interface ClubSummary {
  id: string;
  name: string;
  logoUrl: string | null;
  country: string | null;
}

interface ClubRef {
  id: string;
  name: string;
  logoUrl: string | null;
}

export interface NextMatch {
  id: string;
  kickoffAt: string;
  status: string;
  round: string | null;
  homeScore: number | null;
  awayScore: number | null;
  competition: { name: string; logoUrl: string | null };
  home: ClubRef;
  away: ClubRef;
  stadium: { id: string; name: string; city: string | null } | null;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Erreur ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export interface AppConfig {
  auth: { google: boolean; magicLink: boolean };
}

export const api = {
  config: () => getJson<AppConfig>('/api/config'),
  searchClubs: (q: string) => getJson<ClubSummary[]>(`/api/clubs?q=${encodeURIComponent(q)}`),
  nextMatch: (clubId: string) => getJson<NextMatch>(`/api/clubs/${clubId}/next-match`),
};
