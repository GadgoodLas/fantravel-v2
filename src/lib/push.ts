// Abonnement de cet appareil aux notifications (Web Push).
// Nécessite le service worker : version compilée ou app installée, comme le hors-ligne.
import { api } from '../api';

export type PushState = 'unsupported' | 'blocked' | 'off' | 'on';

function supported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window && 'PushManager' in window && Boolean(navigator.serviceWorker?.controller);
}

// La clé publique VAPID (base64url) au format attendu par le navigateur.
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function registration() {
  return navigator.serviceWorker.ready;
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const sub = await (await registration()).pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

async function serverKey(): Promise<string | null> {
  try {
    return (await api.config()).push.publicKey;
  } catch {
    return null;
  }
}

// Demande la permission si besoin, abonne l'appareil et l'enregistre sur le compte.
export async function enablePush(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (permission === 'denied') return 'blocked';
  if (permission !== 'granted') return 'off';

  const publicKey = await serverKey();
  if (!publicKey) return 'unsupported';
  const reg = await registration();
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  await api.subscribePush(sub.toJSON());
  return 'on';
}

// Désabonne l'appareil (déconnexion ou « Couper »).
export async function disablePush(): Promise<void> {
  if (!supported()) return;
  const sub = await (await registration()).pushManager.getSubscription();
  if (!sub) return;
  await api.unsubscribePush(sub.endpoint).catch(() => undefined);
  await sub.unsubscribe().catch(() => undefined);
}

// À la connexion : si la permission est déjà donnée, (ré)enregistre l'abonnement sur ce compte.
export async function syncPush(): Promise<void> {
  if (!supported() || Notification.permission !== 'granted') return;
  await enablePush().catch(() => undefined);
}
