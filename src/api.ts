// Client HTTP : l'app ne parle qu'à notre serveur, jamais à l'API foot.
// Les cookies de session partent automatiquement (même origine via le proxy Vite).

import { guestToken } from './lib/guest';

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
  hasModerator: boolean;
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
  // Supporters du club qui y vont (comptes et invités). Absent d'une réponse gardée hors-ligne avant S4.
  goingCount?: number;
  // Déplacement autorisé ou non pour les visiteurs ; absent ou null sans fiche.
  awayStatus?: AwayStatus | null;
}

export interface Me {
  id: string;
  name: string;
  email: string;
  image: string | null;
  homeCity: string | null;
  locale: 'fr' | 'en' | 'nl' | 'bg' | 'ar';
  source: string | null;
  isAdmin: boolean;
  clubs: (ClubRef & { role: 'fan' | 'moderator'; verifiedUntil: string | null; mutedUntil: string | null })[];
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

// Supporter venu sans compte : prénom seul.
export interface Guest {
  id: string;
  firstName: string;
}

export interface Presence {
  attendees: Attendee[];
  guests: Guest[];
  goingCount: number;
}

export interface GuestPresence {
  goingCount: number;
  guest: { firstName: string } | null;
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

export type AwayStatus = 'unknown' | 'allowed' | 'restricted' | 'banned';

// Infos propres à un match, pour les supporters visiteurs.
export interface TripInput {
  awayStatus: AwayStatus;
  ticketCount: number | null;
  ticketInfo: string | null;
  entrance: string | null;
  gatesOpenMinutes: number | null;
  transport: string | null;
  notes: string | null;
  sourceUrl: string;
  expectedOn: string | null;
}

export interface Trip extends TripInput {
  updatedAt: string;
}

export interface StadiumSheet {
  stadium: Stadium | null;
  canEdit: boolean;
  // Absents d'une fiche gardée hors-ligne avant cette version, et de la réponse à l'enregistrement du stade.
  trip?: Trip | null;
  canEditTrip?: boolean;
  following?: boolean;
}

export interface MatchAlert {
  id: string;
  body: string;
  createdAt: string;
}

export interface MatchRoom {
  match: { id: string; kickoffAt: string; isMatchDay: boolean };
  goingCount: number;
  alerts: MatchAlert[];
  viewer: { userId: string | null; signedIn: boolean; isMember: boolean; isModerator: boolean; attendance: AttendanceStatus | null; guest?: { firstName: string } | null; guestClaimed?: boolean };
  attendees: Attendee[];
  // Absent d'un salon gardé hors-ligne avant cette version.
  guests?: Guest[];
  meetups: Meetup[];
  messages: ChatMessage[];
}

export type ReportTarget = 'post' | 'comment' | 'message';

export interface ReportItem {
  type: ReportTarget;
  id: string;
  clubId: string;
  clubName: string;
  count: number;
  reasons: string[];
  firstReportedAt: string;
  body: string;
  imageUrl: string | null;
  postId: string | null;
  matchId: string | null;
  author: Author & { mutedUntil: string | null };
}

export type VerificationStatus = 'none' | 'pending' | 'rejected' | 'approved';

export interface VerificationState {
  status: VerificationStatus;
  verifiedUntil: string | null;
  uploadsEnabled: boolean;
  // Administrateur : modérateur de tous les clubs, sans date de fin.
  admin?: boolean;
  challengeCode: string;
  charterVersion: number;
}

export interface PendingVerification {
  id: string;
  createdAt: string;
  proofUrl: string | null;
  declaredName: string | null;
  challengeCode: string | null;
  user: { id: string; name: string; email: string; image: string | null };
  club: { id: string; name: string; logoUrl: string | null };
}

export interface PeerRequest {
  id: string;
  createdAt: string;
  proofUrl: string | null;
  declaredName: string | null;
  challengeCode: string | null;
  user: { id: string; name: string; image: string | null };
  votes: number;
  votedByMe: boolean;
  needed: number;
}

export interface PeerModerator {
  id: string;
  name: string;
  image: string | null;
  verifiedUntil: string;
  flaggedByMe: boolean;
}

export type ModerationAction =
  | 'meetup_created'
  | 'stadium_updated'
  | 'content_removed'
  | 'report_dismissed'
  | 'member_muted'
  | 'member_unmuted'
  | 'moderator_approved'
  | 'moderator_revoked'
  | 'meetup_updated'
  | 'meetup_deleted'
  | 'alert_posted'
  | 'alert_removed'
  | 'guest_removed'
  | 'trip_updated';

export interface ModeratorSummary {
  user: { id: string; name: string; email: string; image: string | null };
  club: { id: string; name: string; logoUrl: string | null };
  verifiedUntil: string;
  verificationMethod: string | null;
  actionCount30d: number;
  recentActions: { action: ModerationAction; details: string | null; createdAt: string }[];
}

export interface FeedbackItem {
  id: string;
  message: string;
  context: string | null;
  userAgent: string | null;
  createdAt: string;
  handledAt: string | null;
  user: { id: string; name: string; email: string } | null;
}

export interface AdminStats {
  totals: {
    users: number;
    members: number;
    followedClubs: number;
    posts: number;
    comments: number;
    messages: number;
    attendances: number;
    meetups: number;
    feedbacks: number;
    active7: number;
    active30: number;
  };
  daily: { day: string; visitors: number; signedInVisitors: number; pageviews: number; signups: number; posts: number }[];
  topClubs: { id: string; name: string; logoUrl: string | null; members: number }[];
  sources: { source: string; arrivals: number; matchViews: number; guests: number; converted: number; accounts: number; going: number }[];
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

async function request<T>(method: string, url: string, body?: unknown, guest?: string | null): Promise<T> {
  const res = await send(method, url, body, guest);
  return res.json() as Promise<T>;
}

// Pour les réponses sans contenu (204).
async function requestEmpty(method: string, url: string, body?: unknown): Promise<void> {
  await send(method, url, body);
}

// Envoi d'une image brute (déjà réduite par l'app).
async function sendImage<T>(url: string, image: Blob): Promise<T> {
  const res = await safeFetch(url, { method: 'POST', headers: { 'Content-Type': image.type }, body: image });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(data.error ?? `Erreur ${res.status}`, res.status);
  }
  return (await res.json()) as T;
}

async function send(method: string, url: string, body?: unknown, guest?: string | null): Promise<Response> {
  const res = await safeFetch(url, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(guest ? { 'X-Guest-Token': guest } : {}),
    },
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
  updateMe: (changes: { locale?: 'fr' | 'en' | 'nl' | 'bg' | 'ar'; source?: string; homeCity?: string | null }) => request<Me>('PATCH', '/api/me', changes),
  deleteAccount: (confirm: string) => requestEmpty('DELETE', '/api/me', { confirm }),
  prepareClaim: (tokens: string[], code: string) => requestEmpty('POST', '/api/guest-claims', { tokens, code }),
  claimGuest: (tokens: string[], code: string | null) =>
    request<{ claimed: string[]; pending: string[] }>('POST', '/api/me/claim-guest', { tokens, code }),
  joinClub: (clubId: string) => request<Me>('PUT', '/api/me/club', { clubId }),
  subscribePush: (subscription: PushSubscriptionJSON) => requestEmpty('POST', '/api/me/push', subscription),
  unsubscribePush: (endpoint: string) => requestEmpty('DELETE', '/api/me/push', { endpoint }),

  feed: (clubId: string, before?: string | null) =>
    request<FeedPage>('GET', `/api/clubs/${clubId}/posts${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  createPost: (clubId: string, body: string, imagePath?: string) =>
    request<FeedPost>('POST', `/api/clubs/${clubId}/posts`, { body, imagePath }),
  // La photo part seule, brute (déjà réduite par l'app) ; on publie ensuite avec son chemin.
  uploadPostImage: (clubId: string, image: Blob) => sendImage<{ path: string; url: string }>(`/api/clubs/${clubId}/posts/images`, image),
  deletePost: (postId: string) => requestEmpty('DELETE', `/api/posts/${postId}`),
  setReaction: (postId: string, on: boolean) => requestEmpty(on ? 'PUT' : 'DELETE', `/api/posts/${postId}/reaction`),
  comments: (postId: string) => request<PostComment[]>('GET', `/api/posts/${postId}/comments`),
  addComment: (postId: string, body: string) => request<PostComment>('POST', `/api/posts/${postId}/comments`, { body }),
  room: (matchId: string, clubId: string) => request<MatchRoom>('GET', `/api/matches/${matchId}/room?clubId=${clubId}`, undefined, guestToken(matchId)),
  setAttendance: (matchId: string, clubId: string, status: AttendanceStatus | null) =>
    status
      ? request<Presence>('PUT', `/api/matches/${matchId}/attendance`, { clubId, status }, guestToken(matchId))
      : request<Presence>('DELETE', `/api/matches/${matchId}/attendance`, { clubId }),
  guestGoing: (matchId: string, clubId: string, firstName: string, source: string | null, token: string) =>
    request<GuestPresence>('PUT', `/api/matches/${matchId}/guest-attendance`, { clubId, firstName, source }, token),
  guestCancel: (matchId: string, clubId: string, token: string) =>
    request<GuestPresence>('DELETE', `/api/matches/${matchId}/guest-attendance`, { clubId }, token),
  removeGuest: (matchId: string, clubId: string, guestId: string) =>
    request<Presence>('DELETE', `/api/matches/${matchId}/guests/${guestId}?clubId=${clubId}`),
  meetups: (matchId: string, clubId: string) => request<Meetup[]>('GET', `/api/matches/${matchId}/meetups?clubId=${clubId}`),
  createMeetup: (matchId: string, clubId: string, placeName: string, meetAt: string) =>
    request<Meetup[]>('POST', `/api/matches/${matchId}/meetups`, { clubId, placeName, meetAt }),
  updateMeetup: (matchId: string, clubId: string, meetupId: string, placeName: string, meetAt: string) =>
    request<Meetup[]>('PATCH', `/api/matches/${matchId}/meetups/${meetupId}`, { clubId, placeName, meetAt }),
  deleteMeetup: (matchId: string, clubId: string, meetupId: string) =>
    request<Meetup[]>('DELETE', `/api/matches/${matchId}/meetups/${meetupId}?clubId=${clubId}`),
  postAlert: (matchId: string, clubId: string, body: string) => request<MatchAlert[]>('POST', `/api/matches/${matchId}/alerts`, { clubId, body }),
  deleteAlert: (matchId: string, clubId: string, alertId: string) =>
    request<MatchAlert[]>('DELETE', `/api/matches/${matchId}/alerts/${alertId}?clubId=${clubId}`),
  voteMeetup: (matchId: string, clubId: string, meetupId: string, on: boolean) =>
    request<Meetup[]>(on ? 'PUT' : 'DELETE', `/api/matches/${matchId}/meetups/${meetupId}/vote`, { clubId }),
  sendMessage: (matchId: string, clubId: string, body: string, clientId?: string) =>
    request<ChatMessage>('POST', `/api/matches/${matchId}/messages`, { clubId, body, clientId }),
  stadium: (matchId: string) => request<StadiumSheet>('GET', `/api/matches/${matchId}/stadium`),
  saveStadium: (matchId: string, input: StadiumInput) =>
    request<StadiumSheet>('PUT', `/api/matches/${matchId}/stadium`, input),
  saveTrip: (matchId: string, input: TripInput, notify: boolean) =>
    request<{ trip: Trip }>('PUT', `/api/matches/${matchId}/trip`, { ...input, notify }),
  followTrip: (matchId: string, on: boolean) => requestEmpty(on ? 'PUT' : 'DELETE', `/api/matches/${matchId}/follow`),

  deleteComment: (postId: string, commentId: string) =>
    requestEmpty('DELETE', `/api/posts/${postId}/comments/${commentId}`),
  deleteMessage: (matchId: string, clubId: string, messageId: string) =>
    requestEmpty('DELETE', `/api/matches/${matchId}/messages/${messageId}?clubId=${clubId}`),

  // Modération
  report: (type: ReportTarget, id: string, reason?: string) => requestEmpty('POST', '/api/reports', { type, id, reason }),
  reports: (clubId: string) => request<ReportItem[]>('GET', `/api/clubs/${clubId}/reports`),
  allReports: () => request<ReportItem[]>('GET', '/api/admin/reports'),
  resolveReport: (type: ReportTarget, id: string, action: 'remove' | 'dismiss') =>
    requestEmpty('POST', '/api/reports/resolve', { type, id, action }),
  muteMember: (clubId: string, userId: string, hours: 0 | 24 | 168) =>
    request<{ mutedUntil: string | null }>('POST', `/api/clubs/${clubId}/members/${userId}/mute`, { hours }),

  // Vérification des modérateurs
  verification: (clubId: string) => request<VerificationState>('GET', `/api/clubs/${clubId}/verification`),
  sendVerificationProof: (clubId: string, image: Blob, declaredName: string, code: string, charterVersion: number) =>
    sendImage<{ status: 'pending' }>(
      `/api/clubs/${clubId}/verification?name=${encodeURIComponent(declaredName)}&code=${encodeURIComponent(code)}&charter=${charterVersion}`,
      image,
    ),
  moderators: () => request<ModeratorSummary[]>('GET', '/api/admin/moderators'),
  sendFeedback: (message: string, context: string) => request<{ ok: true }>('POST', '/api/feedback', { message, context }),
  adminStats: () => request<AdminStats>('GET', '/api/admin/stats'),
  feedbackList: () => request<FeedbackItem[]>('GET', '/api/admin/feedback'),
  markFeedback: (id: string, handled: boolean) => requestEmpty('POST', `/api/admin/feedback/${id}/handled`, { handled }),
  revokeModerator: (userId: string, clubId: string) =>
    requestEmpty('POST', `/api/admin/moderators/${encodeURIComponent(userId)}/${clubId}/revoke`),
  peerRequests: (clubId: string) => request<PeerRequest[]>('GET', `/api/clubs/${clubId}/verification/peers/requests`),
  confirmPeerRequest: (clubId: string, id: string) =>
    request<{ status: 'pending' | 'approved'; votes: number }>('POST', `/api/clubs/${clubId}/verification/peers/requests/${id}/confirm`),
  peerModerators: (clubId: string) => request<PeerModerator[]>('GET', `/api/clubs/${clubId}/verification/peers/moderators`),
  flagModerator: (clubId: string, userId: string, reason: string) =>
    request<{ revoked: boolean }>('POST', `/api/clubs/${clubId}/verification/peers/moderators/${encodeURIComponent(userId)}/flag`, { reason }),
  unflagModerator: (clubId: string, userId: string) =>
    requestEmpty('DELETE', `/api/clubs/${clubId}/verification/peers/moderators/${encodeURIComponent(userId)}/flag`),
  pendingVerifications: () => request<PendingVerification[]>('GET', '/api/admin/verifications'),
  decideVerification: (id: string, approve: boolean) =>
    request<{ status: 'approved' | 'rejected' }>('POST', `/api/admin/verifications/${id}`, { approve }),
};
