// Notifications Web Push (standard du navigateur, clés VAPID ; aucun service tiers payant).
// Les textes partent dans la langue du compte. Un abonnement refusé par le navigateur
// (désinstallé, permission retirée : HTTP 404/410) est supprimé.
import * as webpush from 'web-push';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../db/client';
import { pushSubscription, user } from '../db/schema';

function vapid() {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:contact@fantravel.app';
  return publicKey && privateKey ? { publicKey, privateKey, subject } : null;
}

export function pushPublicKey(): string | null {
  return vapid()?.publicKey ?? null;
}

export type Locale = 'fr' | 'en' | 'nl' | 'bg' | 'ar';

export function toLocale(value: string | null | undefined): Locale {
  return value === 'en' || value === 'nl' || value === 'bg' || value === 'ar' ? value : 'fr';
}

// Le texte dans la langue du destinataire.
export function tr(locale: Locale, texts: Record<Locale, string>): string {
  return texts[locale];
}

export function dateLocale(locale: Locale): string {
  return { fr: 'fr-FR', en: 'en-GB', nl: 'nl-NL', bg: 'bg-BG', ar: 'ar-TN-u-nu-latn' }[locale];
}

export interface Notification {
  title: string;
  body: string;
  // Page à ouvrir au toucher, ex. « /?tab=match ».
  url: string;
  // Notifications du même sujet remplacées plutôt qu'empilées.
  tag: string;
}

// Envoie à chaque utilisateur, sur tous ses appareils, le texte de sa langue.
// ttlSeconds : temps pendant lequel un téléphone éteint peut encore recevoir la notification.
export async function notifyUsers(userIds: string[], build: (locale: Locale) => Notification, ttlSeconds = 60 * 60): Promise<number> {
  const keys = vapid();
  const unique = [...new Set(userIds)];
  if (!keys || unique.length === 0) return 0;

  const subs = await db
    .select({
      id: pushSubscription.id,
      endpoint: pushSubscription.endpoint,
      p256dh: pushSubscription.p256dh,
      auth: pushSubscription.auth,
      locale: user.locale,
    })
    .from(pushSubscription)
    .innerJoin(user, eq(pushSubscription.userId, user.id))
    .where(inArray(pushSubscription.userId, unique));

  const dead: string[] = [];
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      const locale = toLocale(s.locale);
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(build(locale)),
          { vapidDetails: keys, TTL: ttlSeconds, urgency: 'high' },
        );
        sent++;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) dead.push(s.id);
        else console.error(`Notification non envoyée (HTTP ${status ?? '?'})`);
      }
    }),
  );
  if (dead.length) await db.delete(pushSubscription).where(inArray(pushSubscription.id, dead));
  return sent;
}

// ---------- Regroupement des messages du salon ----------
// Au plus une notification « nouveaux messages » toutes les 5 minutes par personne et par salon ;
// les messages arrivés entre-temps sont comptés et annoncés dans la suivante.
const CHAT_WINDOW_MS = 5 * 60_000;
const chatState = new Map<string, { lastSentAt: number; unseen: number }>();

export function shouldNotifyChat(key: string, now = Date.now()): { notify: boolean; count: number } {
  const state = chatState.get(key) ?? { lastSentAt: 0, unseen: 0 };
  state.unseen += 1;
  if (now - state.lastSentAt < CHAT_WINDOW_MS) {
    chatState.set(key, state);
    return { notify: false, count: state.unseen };
  }
  const count = state.unseen;
  chatState.set(key, { lastSentAt: now, unseen: 0 });
  return { notify: true, count };
}

// Pour les tests : repart d'un état vide.
export function resetChatThrottle(): void {
  chatState.clear();
}
