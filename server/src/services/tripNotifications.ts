// La fiche d'un déplacement est publiée ou mise à jour : qui prévenir, et comment.
// - Notification : ceux qui ont touché « Préviens-moi » et les présents du club visiteur ;
// - email : seulement ceux qui ont touché « Préviens-moi » et n'ont aucun appareil abonné aux notifications
//   (sur iPhone, elles n'existent que dans l'app installée).
import { and, eq, inArray, notExists } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { appURL } from '../auth';
import { db } from '../db/client';
import { attendance, club, match, matchFollow, pushSubscription, user } from '../db/schema';
import { isEmailConfigured, sendEmail, tripEmail } from './email';
import { notifyUsers, toLocale, tr } from './push';

// L'offre gratuite de Resend est limitée à 100 emails par jour, partagés avec les liens de connexion :
// les alertes n'en prennent jamais plus de la moitié.
export const DAILY_ALERT_EMAILS = 50;
let budget = { day: '', used: 0 };

function takeEmail(now = new Date()): boolean {
  const day = now.toISOString().slice(0, 10);
  if (budget.day !== day) budget = { day, used: 0 };
  if (budget.used >= DAILY_ALERT_EMAILS) return false;
  budget.used++;
  return true;
}

// Pour les tests : budget du jour remis à zéro.
export function resetAlertEmails(): void {
  budget = { day: '', used: 0 };
}

// Resend refuse les envois trop rapprochés.
const PAUSE_MS = 600;

export async function notifyTripUpdated(t: { matchId: string; awayClubId: string; updatedBy: string }, pauseMs = PAUSE_MS): Promise<void> {
  const home = alias(club, 'home');
  const away = alias(club, 'away');
  const [m] = await db
    .select({ home: home.name, away: away.name })
    .from(match)
    .innerJoin(home, eq(match.homeClubId, home.id))
    .innerJoin(away, eq(match.awayClubId, away.id))
    .where(eq(match.id, t.matchId));
  if (!m) return;
  const title = `${m.home} – ${m.away}`;

  const [followers, attending] = await Promise.all([
    db.select({ id: matchFollow.userId }).from(matchFollow).where(eq(matchFollow.matchId, t.matchId)),
    db
      .select({ id: attendance.userId })
      .from(attendance)
      .where(and(eq(attendance.matchId, t.matchId), eq(attendance.clubId, t.awayClubId))),
  ]);
  const followerIds = followers.map((f) => f.id).filter((id) => id !== t.updatedBy);
  const recipients = [...followerIds, ...attending.map((a) => a.id).filter((id) => id !== t.updatedBy)];

  // Avant l'envoi : un abonnement mort, supprimé pendant l'envoi, ne doit pas déclencher aussi un email.
  const withoutDevice = followerIds.length
    ? await db
        .select({ email: user.email, locale: user.locale })
        .from(user)
        .where(
          and(
            inArray(user.id, followerIds),
            notExists(db.select({ id: pushSubscription.id }).from(pushSubscription).where(eq(pushSubscription.userId, user.id))),
          ),
        )
    : [];

  await notifyUsers(
    recipients,
    (locale) => ({
      title: tr(locale, {
        fr: '🧳 Infos du déplacement',
        en: '🧳 Away trip info',
        nl: '🧳 Info over de uitwedstrijd',
        bg: '🧳 Информация за гостуването',
        ar: '🧳 معلومات التنقّل',
      }),
      body: title,
      url: '/?tab=trip',
      tag: `trip-${t.matchId}`,
    }),
    24 * 60 * 60, // l'info reste utile le lendemain, même téléphone éteint
  );

  if (!isEmailConfigured()) return;
  for (const [i, person] of withoutDevice.entries()) {
    if (!takeEmail()) {
      console.warn(`Alerte déplacement : limite de ${DAILY_ALERT_EMAILS} emails par jour atteinte, ${withoutDevice.length - i} non envoyé(s).`);
      return;
    }
    if (i > 0) await new Promise((r) => setTimeout(r, pauseMs));
    const locale = toLocale(person.locale);
    const url = new URL(`/m/${t.matchId}`, appURL);
    url.searchParams.set('c', t.awayClubId);
    url.searchParams.set('src', 'alerte');
    // Un envoi refusé n'empêche pas les suivants (l'adresse n'est pas journalisée).
    await sendEmail({ to: person.email, ...tripEmail(title, url.toString(), locale) }).catch((err) => console.error('Email d’alerte :', err));
  }
}
