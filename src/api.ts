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

export interface Author {
  id: string;
  name: string;
  image: string | null;
}

export interface FeedPost {
  id: string;
  body: string;
  imageUrl: string | null;
  createdAt: string;
  author: Author;
  reactionCount: number;
  commentCount: number;
  reactedByMe: boolean;
  canDelete: boolean;
}

export interface FeedPage {
  posts: FeedPost[];
  nextBefore: string | null;
  viewer: { signedIn: boolean; isMember: boolean };
}

export interface PostComment {
  id: string;
  body: string;
  createdAt: string;
  author: Author;
  canDelete: boolean;
}

export type AttendanceStatus = 'going' | 'at_stadium';

export interface Attendee {
  status: AttendanceStatus;
  user: Author;
}

export interface Meetup {
  id: string;
  placeName: string;
  lat: number | null;
  lng: number | null;
  meetAt: string;
  createdBy: { id: string; name: string };
  votes: number;
  votedByMe: boolean;
}

export interface ChatMessage {
  id: string;
  body: string;
  createdAt: string;
  clientId?: string | null;
  author: Author;
}

export interface Stadium {
  id: string;
  name: string;
  city: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  awayGate: string | null;
  gatesOpenMinutes: number | null;
  bannedItems: string | null;
  notes: string | null;
  updatedAt: string | null;
}

export interface StadiumInput {
  name: string;
  city: string;
  address: string;
  awayGate: string;
  gatesOpenMinutes: number | null;
  bannedItems: string;
  notes: string;
}

export interface MatchRoom {
  match: { id: string; kickoffAt: string; isMatchDay: boolean };
  goingCount: number;
  viewer: { signedIn: boolean; isMember: boolean; isModerator: boolean; attendance: AttendanceStatus | null };
  attendees: Attendee[];
  meetups: Meetup[];
  messages: ChatMessage[];
}

export interface AppConfig {
  auth: { google: boolean; magicLink: boolean };
  uploads: { images: boolean };
  push: { publicKey: string | null };
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

// Aucune réponse du serveur : réseau coupé (ou serveur injoignable).
export class NetworkError extends Error {
  constructor() {
    super('Réseau indisponible');
  }
}

async function safeFetch(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new NetworkError();
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await send(method, url, body);
  return res.json() as Promise<T>;
}

// Pour les réponses sans contenu (204).
async function requestEmpty(method: string, url: string, body?: unknown): Promise<void> {
  await send(method, url, body);
}

async function send(method: string, url: string, body?: unknown): Promise<Response> {
  const res = await safeFetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(data.error ?? `Erreur ${res.status}`, res.status);
  }
  return res;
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
  subscribePush: (subscription: PushSubscriptionJSON) => requestEmpty('POST', '/api/me/push', subscription),
  unsubscribePush: (endpoint: string) => requestEmpty('DELETE', '/api/me/push', { endpoint }),

  feed: (clubId: string, before?: string | null) =>
    request<FeedPage>('GET', `/api/clubs/${clubId}/posts${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  createPost: (clubId: string, body: string, imagePath?: string) =>
    request<FeedPost>('POST', `/api/clubs/${clubId}/posts`, { body, imagePath }),
  // La photo part seule, brute (déjà réduite par l'app) ; on publie ensuite avec son chemin.
  uploadPostImage: async (clubId: string, image: Blob) => {
    const res = await safeFetch(`/api/clubs/${clubId}/posts/images`, {
      method: 'POST',
      headers: { 'Content-Type': image.type },
      body: image,
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(data.error ?? `Erreur ${res.status}`, res.status);
    }
    return (await res.json()) as { path: string; url: string };
  },
  deletePost: (postId: string) => requestEmpty('DELETE', `/api/posts/${postId}`),
  setReaction: (postId: string, on: boolean) => requestEmpty(on ? 'PUT' : 'DELETE', `/api/posts/${postId}/reaction`),
  comments: (postId: string) => request<PostComment[]>('GET', `/api/posts/${postId}/comments`),
  addComment: (postId: string, body: string) => request<PostComment>('POST', `/api/posts/${postId}/comments`, { body }),
  room: (matchId: string, clubId: string) => request<MatchRoom>('GET', `/api/matches/${matchId}/room?clubId=${clubId}`),
  setAttendance: (matchId: string, clubId: string, status: AttendanceStatus | null) =>
    status
      ? request<Attendee[]>('PUT', `/api/matches/${matchId}/attendance`, { clubId, status })
      : request<Attendee[]>('DELETE', `/api/matches/${matchId}/attendance`, { clubId }),
  meetups: (matchId: string, clubId: string) => request<Meetup[]>('GET', `/api/matches/${matchId}/meetups?clubId=${clubId}`),
  createMeetup: (matchId: string, clubId: string, placeName: string, meetAt: string) =>
    request<Meetup[]>('POST', `/api/matches/${matchId}/meetups`, { clubId, placeName, meetAt }),
  voteMeetup: (matchId: string, clubId: string, meetupId: string, on: boolean) =>
    request<Meetup[]>(on ? 'PUT' : 'DELETE', `/api/matches/${matchId}/meetups/${meetupId}/vote`, { clubId }),
  sendMessage: (matchId: string, clubId: string, body: string, clientId?: string) =>
    request<ChatMessage>('POST', `/api/matches/${matchId}/messages`, { clubId, body, clientId }),
  stadium: (matchId: string) => request<{ stadium: Stadium | null; canEdit: boolean }>('GET', `/api/matches/${matchId}/stadium`),
  saveStadium: (matchId: string, input: StadiumInput) =>
    request<{ stadium: Stadium | null; canEdit: boolean }>('PUT', `/api/matches/${matchId}/stadium`, input),

  deleteComment: (postId: string, commentId: string) =>
    requestEmpty('DELETE', `/api/posts/${postId}/comments/${commentId}`),
};
