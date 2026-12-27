// Durées de conservation (annoncées dans la politique de confidentialité) :
// - contenu supprimé (posts, commentaires, messages) : masqué tout de suite, effacé au bout de 90 jours ;
// - signalements traités : effacés au bout de 12 mois ;
// - demandes de vérification traitées : effacées au bout de 12 mois (la photo, elle, part dès la décision) ;
// - journal de modération et avis des testeurs : 12 mois ;
// - « J'y vais » sans compte : effacé 30 jours après le match ;
// - « Préviens-moi » d'un déplacement : effacé 30 jours après le match ;
// - mesure d'audience : empreintes et sel effacés dès le lendemain (seuls les totaux restent).
import { and, inArray, isNotNull, lt, ne } from 'drizzle-orm';
import { db } from '../db/client';
import { forgetPastVisitors } from './audience';
import { feedback, guestAttendance, match, matchFollow, message, moderationLog, post, postComment, report, verificationRequest } from '../db/schema';

const DAY = 24 * 3_600_000;
export const DELETED_CONTENT_DAYS = 90;
export const GUEST_DAYS = 30;
export const RESOLVED_REPORT_DAYS = 365;

export async function runRetention(now = new Date()) {
  const contentLimit = new Date(now.getTime() - DELETED_CONTENT_DAYS * DAY);
  const reportLimit = new Date(now.getTime() - RESOLVED_REPORT_DAYS * DAY);
  const visitorPrints = await forgetPastVisitors(now);
  const guestLimit = new Date(now.getTime() - GUEST_DAYS * DAY);
  const [messages, comments, posts, reports, verifications, logs, feedbacks, guests, follows] = await Promise.all([
    db.delete(message).where(and(isNotNull(message.deletedAt), lt(message.deletedAt, contentLimit))).returning({ id: message.id }),
    db.delete(postComment).where(and(isNotNull(postComment.deletedAt), lt(postComment.deletedAt, contentLimit))).returning({ id: postComment.id }),
    db.delete(post).where(and(isNotNull(post.deletedAt), lt(post.deletedAt, contentLimit))).returning({ id: post.id }),
    db.delete(report).where(and(isNotNull(report.resolvedAt), lt(report.resolvedAt, reportLimit))).returning({ id: report.id }),
    db
      .delete(verificationRequest)
      .where(and(ne(verificationRequest.status, 'pending'), isNotNull(verificationRequest.reviewedAt), lt(verificationRequest.reviewedAt, reportLimit)))
      .returning({ id: verificationRequest.id }),
    db.delete(moderationLog).where(lt(moderationLog.createdAt, reportLimit)).returning({ id: moderationLog.id }),
    db.delete(feedback).where(lt(feedback.createdAt, reportLimit)).returning({ id: feedback.id }),
    db
      .delete(guestAttendance)
      .where(inArray(guestAttendance.matchId, db.select({ id: match.id }).from(match).where(lt(match.kickoffAt, guestLimit))))
      .returning({ id: guestAttendance.id }),
    db
      .delete(matchFollow)
      .where(inArray(matchFollow.matchId, db.select({ id: match.id }).from(match).where(lt(match.kickoffAt, guestLimit))))
      .returning({ matchId: matchFollow.matchId }),
  ]);
  return { messages: messages.length, comments: comments.length, posts: posts.length, reports: reports.length, verifications: verifications.length, moderationLog: logs.length, feedback: feedbacks.length, guests: guests.length, follows: follows.length, visitorPrints };
}

let timer: NodeJS.Timeout | null = null;

// Au démarrage, puis toutes les 6 heures.
export function startRetention(): void {
  if (timer) return;
  const run = () => runRetention().catch((err) => console.error('Nettoyage des données :', err));
  void run();
  timer = setInterval(() => void run(), 6 * 3_600_000);
  timer.unref();
}
