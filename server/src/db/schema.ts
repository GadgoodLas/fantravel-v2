// Schéma de la V1 FanTravel (voir le plan V1, section « Schéma de données »).
// Une seule base Postgres ; aucune donnée fictive : clubs, stades et matchs
// arrivent par le script d'import (server/scripts/import.ts).
import {
  pgTable,
  pgEnum,
  text,
  integer,
  bigint,
  boolean,
  timestamp,
  doublePrecision,
  date,
  uuid,
  primaryKey,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// ---------- Énumérations ----------

export const regionEnum = pgEnum('region', ['europe', 'africa', 'south_america']);
export const memberRoleEnum = pgEnum('member_role', ['fan', 'moderator']);
export const verificationMethodEnum = pgEnum('verification_method', ['proof', 'sponsor', 'partner']);
export const verificationStatusEnum = pgEnum('verification_status', ['pending', 'approved', 'rejected']);
export const reportTargetEnum = pgEnum('report_target', ['post', 'comment', 'message']);
export const moderationActionEnum = pgEnum('moderation_action', [
  'meetup_created',
  'stadium_updated',
  'content_removed',
  'report_dismissed',
  'member_muted',
  'member_unmuted',
  'moderator_approved',
  'moderator_revoked',
  'meetup_updated',
  'meetup_deleted',
  'alert_posted',
  'alert_removed',
  'guest_removed',
  'trip_updated',
]);
export const reportResolutionEnum = pgEnum('report_resolution', ['removed', 'dismissed']);
export const attendanceStatusEnum = pgEnum('attendance_status', ['going', 'at_stadium']);

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

// ---------- Utilisateurs ----------
// Table `user` de Better Auth, avec deux champs en plus : homeCity et locale.

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  homeCity: text('home_city'),
  locale: text('locale').notNull().default('fr'),
  // Lien suivi par lequel la personne est arrivée avant de créer son compte (?src=…), pour mesurer les campagnes.
  source: text('source'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Tables gérées par Better Auth (sessions, comptes Google, jetons de vérification).
// Les noms des propriétés suivent le schéma attendu par Better Auth.

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    token: text('token').notNull().unique(),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  },
  (t) => [index('session_user_idx').on(t.userId)],
);

export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scope: text('scope'),
    // Toujours null : la connexion par mot de passe est désactivée.
    password: text('password'),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('account_user_idx').on(t.userId)],
);

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---------- Référentiel foot (rempli par l'import) ----------
// externalId = identifiant Highlightly (source retenue pour la V1).

export const competition = pgTable('competition', {
  id: uuid('id').defaultRandom().primaryKey(),
  externalId: bigint('external_id', { mode: 'number' }).notNull().unique(),
  name: text('name').notNull(),
  logoUrl: text('logo_url'),
  region: regionEnum('region').notNull(),
  season: integer('season').notNull(),
});

export const stadium = pgTable('stadium', {
  id: uuid('id').defaultRandom().primaryKey(),
  externalId: bigint('external_id', { mode: 'number' }).unique(),
  name: text('name').notNull(),
  city: text('city'),
  address: text('address'),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  // Infos de déplacement, saisies par les modérateurs (étape 6)
  awayGate: text('away_gate'),
  gatesOpenMinutes: integer('gates_open_minutes'),
  bannedItems: text('banned_items'),
  notes: text('notes'),
  updatedAt: timestamp('updated_at', { withTimezone: true }),
  updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
});

export const club = pgTable(
  'club',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    externalId: bigint('external_id', { mode: 'number' }).notNull().unique(),
    name: text('name').notNull(),
    shortName: text('short_name'),
    logoUrl: text('logo_url'),
    country: text('country'),
    stadiumId: uuid('stadium_id').references(() => stadium.id),
  },
  (t) => [index('club_name_idx').on(t.name)],
);

export const match = pgTable(
  'match',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    externalId: bigint('external_id', { mode: 'number' }).notNull().unique(),
    competitionId: uuid('competition_id').notNull().references(() => competition.id),
    homeClubId: uuid('home_club_id').notNull().references(() => club.id),
    awayClubId: uuid('away_club_id').notNull().references(() => club.id),
    stadiumId: uuid('stadium_id').references(() => stadium.id),
    kickoffAt: timestamp('kickoff_at', { withTimezone: true }).notNull(),
    // Statut court de la source (NS, 1H, HT, 2H, FT, PST…)
    status: text('status').notNull(),
    round: text('round'),
    homeScore: integer('home_score'),
    awayScore: integer('away_score'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('match_home_kickoff_idx').on(t.homeClubId, t.kickoffAt),
    index('match_away_kickoff_idx').on(t.awayClubId, t.kickoffAt),
  ],
);

// ---------- Appartenance au club et vérification ----------

export const clubMember = pgTable(
  'club_member',
  {
    userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
    clubId: uuid('club_id').notNull().references(() => club.id),
    // Règle métier : 'moderator' seulement si verifiedUntil est dans le futur.
    role: memberRoleEnum('role').notNull().default('fan'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    verifiedUntil: timestamp('verified_until', { withTimezone: true }),
    verificationMethod: verificationMethodEnum('verification_method'),
    // Mis en sourdine par un modérateur : lecture seule jusqu'à cette date.
    mutedUntil: timestamp('muted_until', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.clubId] })],
);

export const verificationRequest = pgTable('verification_request', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  clubId: uuid('club_id').notNull().references(() => club.id),
  method: verificationMethodEnum('method').notNull(),
  // Justificatif supprimé dès la décision : proofUrl et declaredName sont alors remis à null.
  proofUrl: text('proof_url'),
  // Nom tel qu'écrit sur la carte, déclaré par le supporter (à comparer avec la photo).
  declaredName: text('declared_name'),
  // Code affiché par l'app, à recopier à la main à côté de la carte sur la photo.
  challengeCode: text('challenge_code'),
  // Acceptation de la charte des modérateurs (version et date), obligatoire pour envoyer la demande.
  charterVersion: integer('charter_version'),
  charterAcceptedAt: timestamp('charter_accepted_at', { withTimezone: true }),
  status: verificationStatusEnum('status').notNull().default('pending'),
  reviewedBy: text('reviewed_by').references(() => user.id),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  createdAt: createdAt(),
});

// Un modérateur vérifié du club confirme une demande ; à 3 confirmations, la demande est validée.
export const verificationVote = pgTable(
  'verification_vote',
  {
    requestId: uuid('request_id')
      .notNull()
      .references(() => verificationRequest.id, { onDelete: 'cascade' }),
    moderatorId: text('moderator_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.requestId, t.moderatorId] })],
);

// Un modérateur du club en signale un autre ; à 3 signalements (60 jours), le rôle est retiré.
export const moderatorFlag = pgTable(
  'moderator_flag',
  {
    clubId: uuid('club_id')
      .notNull()
      .references(() => club.id),
    targetId: text('target_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    reporterId: text('reporter_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    reason: text('reason'),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.clubId, t.targetId, t.reporterId] })],
);

// ---------- Jour de match ----------

export const attendance = pgTable(
  'attendance',
  {
    userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
    matchId: uuid('match_id').notNull().references(() => match.id),
    // Le club que l'on accompagne (un match oppose deux clubs ; un seul choix par match).
    clubId: uuid('club_id').notNull().references(() => club.id),
    status: attendanceStatusEnum('status').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.matchId] })],
);

// « J'y vais » sans compte : un prénom, sans email ni adresse IP. Effacé 30 jours après le match.
export const guestAttendance = pgTable(
  'guest_attendance',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    matchId: uuid('match_id').notNull().references(() => match.id),
    clubId: uuid('club_id').notNull().references(() => club.id),
    firstName: text('first_name').notNull(),
    // Hachage du jeton gardé sur l'appareil (le jeton lui-même n'est jamais stocké).
    tokenHash: text('token_hash').notNull().unique(),
    source: text('source'),
    // Retiré par un modérateur : la ligne reste pour que cet appareil ne puisse pas se réinscrire.
    removedAt: timestamp('removed_at', { withTimezone: true }),
    // Rattaché à un compte : le prénom est vidé, la ligne reste pour que l'appareil ne soit pas compté deux fois.
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    // Code à usage unique porté par le lien de connexion (email ouvert dans un autre navigateur) : haché, 30 minutes.
    claimCodeHash: text('claim_code_hash'),
    claimExpiresAt: timestamp('claim_expires_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('guest_attendance_match_club_idx').on(t.matchId, t.clubId), index('guest_attendance_claim_idx').on(t.claimCodeHash)],
).enableRLS();

export const meetup = pgTable('meetup', {
  id: uuid('id').defaultRandom().primaryKey(),
  matchId: uuid('match_id').notNull().references(() => match.id),
  clubId: uuid('club_id').notNull().references(() => club.id),
  // Proposé uniquement par un modérateur du club
  createdBy: text('created_by').notNull().references(() => user.id),
  placeName: text('place_name').notNull(),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  meetAt: timestamp('meet_at', { withTimezone: true }).notNull(),
  // Rappel « 1 h avant » déjà envoyé (jamais deux fois, même après un redémarrage).
  reminderSentAt: timestamp('reminder_sent_at', { withTimezone: true }),
  createdAt: createdAt(),
});

// Info de dernière minute épinglée en haut de la page du match par un modérateur du club
// (« Métro L10 fermé, prenez la L8 »). Publique ; les présents reçoivent une notification.
export const matchAlert = pgTable('match_alert', {
  id: uuid('id').defaultRandom().primaryKey(),
  matchId: uuid('match_id').notNull().references(() => match.id),
  clubId: uuid('club_id').notNull().references(() => club.id),
  createdBy: text('created_by').notNull().references(() => user.id),
  body: text('body').notNull(),
  createdAt: createdAt(),
});

// Fiche du déplacement : les infos propres à CE match pour les supporters visiteurs (la fiche du stade, elle,
// resservira au match suivant). Une par match, tenue par les modérateurs du club visiteur, toujours avec sa source.
export const awayStatusEnum = pgEnum('away_status', ['unknown', 'allowed', 'restricted', 'banned']);

export const matchTrip = pgTable('match_trip', {
  matchId: uuid('match_id').primaryKey().references(() => match.id, { onDelete: 'cascade' }),
  awayStatus: awayStatusEnum('away_status').notNull().default('unknown'),
  ticketCount: integer('ticket_count'),
  // Vente, retrait ou échange des billets.
  ticketInfo: text('ticket_info'),
  entrance: text('entrance'),
  gatesOpenMinutes: integer('gates_open_minutes'),
  transport: text('transport'),
  notes: text('notes'),
  // Page officielle (club, UEFA, préfecture…) d'où viennent les infos.
  sourceUrl: text('source_url').notNull(),
  // Jour où les consignes officielles sont attendues, tant qu'elles ne sont pas sorties.
  expectedOn: date('expected_on', { mode: 'string' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
}).enableRLS();

// « Préviens-moi » : prévenu quand la fiche du déplacement est publiée ou mise à jour. Effacé 30 jours après le match.
export const matchFollow = pgTable(
  'match_follow',
  {
    userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
    matchId: uuid('match_id').notNull().references(() => match.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.matchId] }), index('match_follow_match_idx').on(t.matchId)],
).enableRLS();

export const meetupVote = pgTable(
  'meetup_vote',
  {
    meetupId: uuid('meetup_id').notNull().references(() => meetup.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.meetupId, t.userId] })],
);

// ---------- Social ----------

export const post = pgTable(
  'post',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clubId: uuid('club_id').notNull().references(() => club.id),
    authorId: text('author_id').notNull().references(() => user.id),
    body: text('body').notNull(),
    imageUrl: text('image_url'),
    createdAt: createdAt(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [index('post_club_created_idx').on(t.clubId, t.createdAt)],
);

export const postReaction = pgTable(
  'post_reaction',
  {
    postId: uuid('post_id').notNull().references(() => post.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId] })],
);

export const postComment = pgTable(
  'post_comment',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    postId: uuid('post_id').notNull().references(() => post.id, { onDelete: 'cascade' }),
    authorId: text('author_id').notNull().references(() => user.id),
    body: text('body').notNull(),
    createdAt: createdAt(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [index('post_comment_post_created_idx').on(t.postId, t.createdAt)],
);

// Salon du match : un par couple (match, club) ; les supporters adverses sont séparés.
export const message = pgTable(
  'message',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    matchId: uuid('match_id').notNull().references(() => match.id),
    clubId: uuid('club_id').notNull().references(() => club.id),
    authorId: text('author_id').notNull().references(() => user.id),
    body: text('body').notNull(),
    // Identifiant choisi par l'app : un message renvoyé après une coupure réseau n'est enregistré qu'une fois.
    clientId: text('client_id'),
    createdAt: createdAt(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('message_room_created_idx').on(t.matchId, t.clubId, t.createdAt),
    uniqueIndex('message_author_client_idx').on(t.authorId, t.clientId),
  ],
);

export const pushSubscription = pgTable('push_subscription', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: createdAt(),
});

// ---------- Modération ----------

// Signalement d'un post, d'un commentaire ou d'un message, traité par les modérateurs du club.
export const report = pgTable(
  'report',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clubId: uuid('club_id').notNull().references(() => club.id),
    targetType: reportTargetEnum('target_type').notNull(),
    targetId: uuid('target_id').notNull(),
    reporterId: text('reporter_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
    reason: text('reason'),
    createdAt: createdAt(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolvedBy: text('resolved_by').references(() => user.id),
    resolution: reportResolutionEnum('resolution'),
  },
  (t) => [
    uniqueIndex('report_target_reporter_idx').on(t.targetType, t.targetId, t.reporterId),
    index('report_club_open_idx').on(t.clubId, t.resolvedAt),
  ],
);

// ---------- Quotas des API externes ----------

// Requêtes envoyées par jour (UTC) à une API au quota limité (Highlightly : 100 par jour en gratuit).
// Partagé entre l'import quotidien et le suivi des scores en direct.
export const apiUsage = pgTable(
  'api_usage',
  {
    provider: text('provider').notNull(),
    day: text('day').notNull(), // AAAA-MM-JJ (UTC)
    requests: integer('requests').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.provider, t.day] })],
);

// Journal des actions de modération (consultable par l'administrateur, gardé 12 mois).
export const moderationLog = pgTable(
  'moderation_log',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clubId: uuid('club_id').notNull().references(() => club.id),
    // null si le modérateur a supprimé son compte : l'action reste, pas son nom.
    actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
    action: moderationActionEnum('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    // Résumé lisible : extrait du contenu retiré, lieu du rendez-vous, durée de lecture seule…
    details: text('details'),
    createdAt: createdAt(),
  },
  (t) => [index('moderation_log_club_created_idx').on(t.clubId, t.createdAt), index('moderation_log_actor_idx').on(t.actorId)],
);

// ---------- Avis des testeurs ----------

// « Donner mon avis » : bugs et idées envoyés depuis l'app (avec ou sans compte). Gardés 12 mois.
export const feedback = pgTable(
  'feedback',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    // Supprimé avec le compte (le message peut contenir des informations personnelles).
    userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
    message: text('message').notNull(),
    // Où était la personne : onglet, club, page.
    context: text('context'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
    handledAt: timestamp('handled_at', { withTimezone: true }),
  },
  (t) => [index('feedback_created_idx').on(t.createdAt)],
);

// ---------- Mesure d'audience anonyme (sans cookie) ----------
// Un visiteur unique du jour = empreinte (adresse IP + navigateur + « sel » du jour), hachée.
// Le sel et les empreintes sont effacés le lendemain : impossible ensuite de relier une visite
// à une personne ou de suivre quelqu'un d'un jour à l'autre. Seuls les totaux par jour restent.
export const visitSalt = pgTable('visit_salt', {
  day: text('day').primaryKey(), // AAAA-MM-JJ (UTC)
  salt: text('salt').notNull(),
});

export const visitUnique = pgTable(
  'visit_unique',
  {
    day: text('day').notNull(),
    hash: text('hash').notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.hash] })],
);

export const visitDaily = pgTable('visit_daily', {
  day: text('day').primaryKey(),
  visitors: integer('visitors').notNull().default(0),
  pageviews: integer('pageviews').notNull().default(0),
  // Visiteurs connectés à un compte ce jour-là (le reste : visiteurs sans compte).
  signedInVisitors: integer('signed_in_visitors').notNull().default(0),
});

// D'où arrivent les visiteurs (lien ?src=… : vidéo, flyer, partage…), compté par jour, sans identifiant.
export const visitSource = pgTable(
  'visit_source',
  {
    day: text('day').notNull(),
    source: text('source').notNull(),
    arrivals: integer('arrivals').notNull().default(0),
    // Visites où la carte du match s'est affichée (les autres sont parties avant).
    matchViews: integer('match_views').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.source] })],
);
