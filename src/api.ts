// Client HTTP : l'app ne parle qu'à notre serveur, jamais à l'API foot.
// Les cookies de session partent automatiquement (même origine via le proxy Vite).

export interface ClubSummary {
  id: string;
  name: string;
  logoUrl: string | null;
  country: string | null;
}

export interface ClubDetail extends ClubSummary {
  shortName: string | null;
  stadium: { id: string; name: string; city: string | null } | null;
  memberCount: number;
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

export interface Me {
  id: string;
  name: string;
  email: string;
  image: string | null;
  homeCity: string | null;
  locale: 'fr' | 'en';
  clubs: (ClubRef & { role: 'fan' | 'moderator'; verifiedUntil: string | null })[];
}

export interface AppConfig {
  auth: { google: boolean; magicLink: boolean };
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(data.error ?? `Erreur ${res.status}`, res.status);
  }
  return res.json() as Promise<T>;
}

export const api = {
  config: () => request<AppConfig>('GET', '/api/config'),
  searchClubs: (q: string) => request<ClubSummary[]>('GET', `/api/clubs?q=${encodeURIComponent(q)}`),
  club: (id: string) => request<ClubDetail>('GET', `/api/clubs/${id}`),
  // null quand le club n'a aucun match à venir
  nextMatch: (clubId: string) =>
    request<NextMatch>('GET', `/api/clubs/${clubId}/next-match`).catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }),
  me: () => request<Me>('GET', '/api/me'),
  updateMe: (changes: { locale?: 'fr' | 'en'; homeCity?: string | null }) => request<Me>('PATCH', '/api/me', changes),
  joinClub: (clubId: string) => request<Me>('PUT', '/api/me/club', { clubId }),
};
