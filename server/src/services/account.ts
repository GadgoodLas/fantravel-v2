// Droits RGPD : export des données d'un compte et suppression définitive.
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { db } from '../db/client';
import {
  attendance,
  club,
  clubMember,
  feedback,
  match,
  matchAlert,
  matchFollow,
  moderatorFlag,
  verificationVote,
  meetup,
  meetupVote,
  moderationLog,
  message,
  post,
  postComment,
  postReaction,
  pushSubscription,
  report,
  user,
  verificationRequest,
} from '../db/schema';
import { emitToRoom } from '../realtime';
import { BUCKET, PROOF_BUCKET, removeObjects } from './storage';

// Chemin d'une photo dans le bucket public, d'après son adresse publique.
export function imagePathFromUrl(url: string): string | null {
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const i = url.indexOf(marker);
  return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length));
}

// Supprime la photo d'un post retiré (en arrière-plan, sans bloquer la réponse).
export function forgetPostImage(imageUrl: string | null): void {
  const path = imageUrl ? imagePathFromUrl(imageUrl) : null;
  if (path) removeObjects(BUCKET, [path]).catch((err) => console.error('Photo non supprimée :', err));
}

// Tout ce que FanTravel garde sur une personne, lisible (JSON).
export async function exportAccount(userId: string) {
  const [profile] = await db
    .select({ id: user.id, name: user.name, email: user.email, image: user.image, homeCity: user.homeCity, locale: user.locale, createdAt: user.createdAt })
    .from(user)
    .where(eq(user.id, userId));

  const [clubs, posts, comments, reactions, messages, attendances, meetupVotes, meetupsCreated, alertsPosted, moderatorConfirmations, moderatorFlagsGiven, reports, verifications, devices, moderation, feedbacks, tripAlerts] = await Promise.all([
    db
      .select({ club: club.name, role: clubMember.role, joinedAt: clubMember.joinedAt, verifiedUntil: clubMember.verifiedUntil, mutedUntil: clubMember.mutedUntil })
      .from(clubMember)
      .innerJoin(club, eq(clubMember.clubId, club.id))
      .where(eq(clubMember.userId, userId)),
    db.select({ id: post.id, body: post.body, imageUrl: post.imageUrl, createdAt: post.createdAt, deletedAt: post.deletedAt }).from(post).where(eq(post.authorId, userId)),
    db
      .select({ id: postComment.id, postId: postComment.postId, body: postComment.body, createdAt: postComment.createdAt, deletedAt: postComment.deletedAt })
      .from(postComment)
      .where(eq(postComment.authorId, userId)),
    db.select({ postId: postReaction.postId, createdAt: postReaction.createdAt }).from(postReaction).where(eq(postReaction.userId, userId)),
    db
      .select({ id: message.id, matchId: message.matchId, body: message.body, createdAt: message.createdAt, deletedAt: message.deletedAt })
      .from(message)
      .where(eq(message.authorId, userId)),
    db
      .select({ matchId: attendance.matchId, kickoffAt: match.kickoffAt, status: attendance.status })
      .from(attendance)
      .innerJoin(match, eq(attendance.matchId, match.id))
      .where(eq(attendance.userId, userId)),
    db.select({ meetupId: meetupVote.meetupId }).from(meetupVote).where(eq(meetupVote.userId, userId)),
    db.select({ id: meetup.id, placeName: meetup.placeName, meetAt: meetup.meetAt }).from(meetup).where(eq(meetup.createdBy, userId)),
    db.select({ body: matchAlert.body, createdAt: matchAlert.createdAt }).from(matchAlert).where(eq(matchAlert.createdBy, userId)),
    db.select({ requestId: verificationVote.requestId, createdAt: verificationVote.createdAt }).from(verificationVote).where(eq(verificationVote.moderatorId, userId)),
    db
      .select({ clubId: moderatorFlag.clubId, reason: moderatorFlag.reason, createdAt: moderatorFlag.createdAt })
      .from(moderatorFlag)
      .where(eq(moderatorFlag.reporterId, userId)),
    db
      .select({ type: report.targetType, targetId: report.targetId, reason: report.reason, createdAt: report.createdAt })
      .from(report)
      .where(eq(report.reporterId, userId)),
    db
      .select({ status: verificationRequest.status, createdAt: verificationRequest.createdAt, reviewedAt: verificationRequest.reviewedAt })
      .from(verificationRequest)
      .where(eq(verificationRequest.userId, userId)),
    db.select({ createdAt: pushSubscription.createdAt }).from(pushSubscription).where(eq(pushSubscription.userId, userId)),
    db
      .select({ action: moderationLog.action, details: moderationLog.details, createdAt: moderationLog.createdAt })
      .from(moderationLog)
      .where(eq(moderationLog.actorId, userId)),
    db.select({ message: feedback.message, context: feedback.context, createdAt: feedback.createdAt }).from(feedback).where(eq(feedback.userId, userId)),
    db.select({ matchId: matchFollow.matchId, createdAt: matchFollow.createdAt }).from(matchFollow).where(eq(matchFollow.userId, userId)),
  ]);

  return {
    exportedAt: new Date().toISOString(),
    profile,
    clubs,
    posts,
    comments,
    reactions,
    messages,
    attendances,
    meetupVotes,
    meetupsCreated,
    alertsPosted,
    moderatorConfirmations,
    moderatorFlagsGiven,
    reports,
    moderatorVerifications: verifications,
    notificationDevices: devices.length,
    moderationActions: moderation,
    feedback: feedbacks,
    tripAlerts,
  };
}

// Suppression définitive : le compte et tout ce qu'il a publié (posts, photos, commentaires, messages,
// rendez-vous créés), ses présences, votes, signalements, abonnements aux notifications et sessions.
export async function deleteAccount(userId: string): Promise<void> {
  const images = (await db.select({ url: post.imageUrl }).from(post).where(and(eq(post.authorId, userId), isNotNull(post.imageUrl))))
    .map((r) => (r.url ? imagePathFromUrl(r.url) : null))
    .filter((p): p is string => Boolean(p));
  const proofs = (
    await db
      .select({ path: verificationRequest.proofUrl })
      .from(verificationRequest)
      .where(and(eq(verificationRequest.userId, userId), isNotNull(verificationRequest.proofUrl)))
  )
    .map((r) => r.path)
    .filter((p): p is string => Boolean(p));

  const removedMessages = await db.transaction(async (tx) => {
    const msgs = await tx
      .delete(message)
      .where(eq(message.authorId, userId))
      .returning({ id: message.id, matchId: message.matchId, clubId: message.clubId });
    await tx.delete(postComment).where(eq(postComment.authorId, userId));
    // Les commentaires et réactions des autres sur ses posts partent avec les posts (cascade).
    await tx.delete(post).where(eq(post.authorId, userId));
    await tx.delete(matchAlert).where(eq(matchAlert.createdBy, userId));
    const created = await tx.select({ id: meetup.id }).from(meetup).where(eq(meetup.createdBy, userId));
    if (created.length) await tx.delete(meetup).where(inArray(meetup.id, created.map((m) => m.id)));
    // Traces de modération laissées sur le contenu des autres : on garde la décision, pas le nom.
    await tx.update(report).set({ resolvedBy: null }).where(eq(report.resolvedBy, userId));
    await tx.update(verificationRequest).set({ reviewedBy: null }).where(eq(verificationRequest.reviewedBy, userId));
    // Le reste (sessions, comptes de connexion, adhésions, présences, votes, signalements,
    // demandes de vérification, abonnements aux notifications, « Préviens-moi ») part en cascade.
    await tx.delete(user).where(eq(user.id, userId));
    return msgs;
  });

  for (const m of removedMessages) emitToRoom(m.matchId, m.clubId, 'message:delete', { id: m.id });
  await Promise.all([
    removeObjects(BUCKET, images).catch((err) => console.error('Photos non supprimées :', err)),
    removeObjects(PROOF_BUCKET, proofs).catch((err) => console.error('Justificatifs non supprimés :', err)),
  ]);
}
