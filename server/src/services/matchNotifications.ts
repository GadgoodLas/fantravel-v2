// Quand et à qui notifier, autour d'un match. Textes FR / EN.
import { and, eq, gte, isNull, lte } from 'drizzle-orm';
import { db } from '../db/client';
import { attendance, club, meetup, meetupVote } from '../db/schema';
import { roomMemberIds } from '../realtime';
import { dateLocale, notifyUsers, shouldNotifyChat, tr, type Locale } from './push';

const TAB_MATCH = '/?tab=match';

// Membres du club qui ont dit « J'y vais » ou « Je suis au stade » pour ce match.
async function attendingMembers(matchId: string, clubId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: attendance.userId })
    .from(attendance)
    .where(and(eq(attendance.matchId, matchId), eq(attendance.clubId, clubId)));
  return rows.map((r) => r.userId);
}

function formatTime(date: Date, locale: Locale, timeZone?: string): string {
  return date.toLocaleString(dateLocale(locale), {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timeZone ?? process.env.NOTIFY_TIMEZONE ?? 'Europe/Paris',
  });
}

// Un modérateur vient de fixer un rendez-vous : on prévient les présents (sauf lui).
export async function notifyMeetupCreated(m: { matchId: string; clubId: string; createdBy: string; placeName: string; meetAt: Date }) {
  const recipients = (await attendingMembers(m.matchId, m.clubId)).filter((id) => id !== m.createdBy);
  return notifyUsers(recipients, (locale) => ({
    title: tr(locale, { fr: '📍 Rendez-vous fixé', en: '📍 Meeting point set', nl: '📍 Verzamelpunt bekend', bg: '📍 Сборът е определен', ar: '📍 تم تحديد التجمّع' }),
    body: `${m.placeName} · ${formatTime(m.meetAt, locale)}`,
    url: TAB_MATCH,
    tag: `meetup-${m.matchId}`,
  }));
}

// Rendez-vous modifié : les présents (sauf l'auteur de la modification) reçoivent le nouveau lieu et la nouvelle heure.
export async function notifyMeetupUpdated(m: { matchId: string; clubId: string; updatedBy: string; placeName: string; meetAt: Date }) {
  const recipients = (await attendingMembers(m.matchId, m.clubId)).filter((id) => id !== m.updatedBy);
  return notifyUsers(recipients, (locale) => ({
    title: tr(locale, { fr: '📍 Rendez-vous modifié', en: '📍 Meeting point changed', nl: '📍 Verzamelpunt gewijzigd', bg: '📍 Сборът е променен', ar: '📍 تم تغيير التجمّع' }),
    body: `${m.placeName} · ${formatTime(m.meetAt, locale)}`,
    url: TAB_MATCH,
    tag: `meetup-${m.matchId}`,
  }));
}

// Info de dernière minute épinglée : tous les présents, même s'ils regardent le salon.
export async function notifyMatchAlert(a: { matchId: string; clubId: string; createdBy: string; body: string }) {
  const recipients = (await attendingMembers(a.matchId, a.clubId)).filter((id) => id !== a.createdBy);
  return notifyUsers(recipients, (locale) => ({
    title: tr(locale, { fr: '📢 Info de dernière minute', en: '📢 Last-minute info', nl: '📢 Laatste nieuws', bg: '📢 Последна информация', ar: '📢 آخر المستجدات' }),
    body: a.body,
    url: TAB_MATCH,
    tag: `alert-${a.matchId}`,
  }));
}

// Nouveau message : les présents qui ne sont pas déjà dans le salon, regroupés par fenêtre de 5 min.
export async function notifyChatMessage(m: { matchId: string; clubId: string; authorId: string; authorName: string; body: string }) {
  const [attending, inRoom] = await Promise.all([attendingMembers(m.matchId, m.clubId), roomMemberIds(m.matchId, m.clubId)]);
  const candidates = attending.filter((id) => id !== m.authorId && !inRoom.has(id));

  const batches = new Map<number, string[]>();
  for (const id of candidates) {
    const { notify, count } = shouldNotifyChat(`${id}:${m.matchId}:${m.clubId}`);
    if (notify) batches.set(count, [...(batches.get(count) ?? []), id]);
  }

  let sent = 0;
  for (const [count, ids] of batches) {
    sent += await notifyUsers(ids, (locale) => ({
      title: tr(locale, { fr: '💬 Salon du match', en: '💬 Match room', nl: '💬 Wedstrijdroom', bg: '💬 Чат на мача', ar: '💬 دردشة المباراة' }),
      body:
        count > 1
          ? tr(locale, {
              fr: `${count} nouveaux messages, dont ${m.authorName} : ${m.body}`,
              en: `${count} new messages, including ${m.authorName}: ${m.body}`,
              nl: `${count} nieuwe berichten, waaronder ${m.authorName}: ${m.body}`,
              bg: `${count} нови съобщения, сред които ${m.authorName}: ${m.body}`,
              ar: `${count} رسائل جديدة، منها ${m.authorName}: ${m.body}`,
            })
          : `${m.authorName} : ${m.body}`,
      url: TAB_MATCH,
      tag: `chat-${m.matchId}`,
    }));
  }
  return sent;
}

// Rappel 1 h avant chaque rendez-vous (présents + ceux qui ont voté « OK »). Lancé chaque minute.
export async function runMeetupReminders(now = new Date()): Promise<number> {
  const due = await db
    .select({ id: meetup.id, matchId: meetup.matchId, clubId: meetup.clubId, placeName: meetup.placeName, meetAt: meetup.meetAt, clubName: club.name })
    .from(meetup)
    .innerJoin(club, eq(meetup.clubId, club.id))
    .where(
      and(
        isNull(meetup.reminderSentAt),
        gte(meetup.meetAt, now),
        lte(meetup.meetAt, new Date(now.getTime() + 60 * 60_000)),
      ),
    );

  let sent = 0;
  for (const m of due) {
    // Marqué d'abord : un redémarrage du serveur ne renverra pas le rappel.
    const claimed = await db
      .update(meetup)
      .set({ reminderSentAt: now })
      .where(and(eq(meetup.id, m.id), isNull(meetup.reminderSentAt)))
      .returning({ id: meetup.id });
    if (claimed.length === 0) continue;

    const voters = await db
      .select({ userId: meetupVote.userId })
      .from(meetupVote)
      .where(eq(meetupVote.meetupId, m.id));
    const recipients = [...(await attendingMembers(m.matchId, m.clubId)), ...voters.map((v) => v.userId)];
    const minutes = Math.max(1, Math.round((m.meetAt.getTime() - now.getTime()) / 60_000));

    sent += await notifyUsers(recipients, (locale) => ({
      title: tr(locale, { fr: `⏰ Rendez-vous dans ${minutes} min`, en: `⏰ Meetup in ${minutes} min`, nl: `⏰ Verzamelen over ${minutes} min`, bg: `⏰ Сбор след ${minutes} мин`, ar: `⏰ التجمّع بعد ${minutes} دقيقة` }),
      body: `${m.placeName} · ${formatTime(m.meetAt, locale)} · ${m.clubName}`,
      url: TAB_MATCH,
      tag: `meetup-reminder-${m.id}`,
    }));
  }
  return sent;
}

let timer: NodeJS.Timeout | null = null;

export function startMeetupReminders(): void {
  if (timer) return;
  timer = setInterval(() => {
    runMeetupReminders().catch((err) => console.error('Rappels de rendez-vous :', err));
  }, 60_000);
  timer.unref();
}
