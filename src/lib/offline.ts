// Données gardées pour le stade, où le réseau sature souvent.
// Le service worker met en cache les lectures d'API ; ici on déclenche ces lectures à l'avance.
import { useEffect, useState } from 'react';

const SAVED_KEY = 'ft.offline';

interface Saved {
  matchId: string;
  savedAt: string;
}

function readSaved(): Saved | null {
  try {
    return JSON.parse(window.localStorage.getItem(SAVED_KEY) ?? 'null') as Saved | null;
  } catch {
    return null;
  }
}

// Le hors-ligne n'est actif que si un service worker contrôle la page (version compilée / app installée).
export function offlineSupported(): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller);
}

export function offlineSavedAt(matchId: string): string | null {
  const saved = readSaved();
  return saved?.matchId === matchId ? saved.savedAt : null;
}

// Télécharge tout ce qu'il faut pour le jour du match : l'app, la fiche du stade, le salon, le club.
export async function keepOffline(matchId: string, clubId: string): Promise<boolean> {
  const urls = [
    '/',
    '/api/config',
    '/api/me',
    `/api/clubs/${clubId}`,
    `/api/clubs/${clubId}/next-match`,
    `/api/matches/${matchId}/stadium`,
    `/api/matches/${matchId}/room?clubId=${clubId}`,
  ];
  const results = await Promise.allSettled(urls.map((url) => fetch(url, { cache: 'no-store' })));
  const ok = results.every((r) => r.status === 'fulfilled' && (r.value.ok || r.value.status === 401));
  if (ok) {
    try {
      window.localStorage.setItem(SAVED_KEY, JSON.stringify({ matchId, savedAt: new Date().toISOString() } satisfies Saved));
    } catch {
      // stockage indisponible : les données sont tout de même en cache
    }
  }
  return ok;
}

// Déconnexion : rien de privé ne doit rester sur l'appareil.
export async function clearOfflineData(): Promise<void> {
  try {
    window.localStorage.removeItem(SAVED_KEY);
    // Brouillons et messages en attente : liés au compte, ils ne restent pas sur l'appareil après déconnexion.
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith('ft.draft.') || key.startsWith('ft.pending.')) window.localStorage.removeItem(key);
    }
    navigator.serviceWorker?.controller?.postMessage('clear-api');
    if ('caches' in window) await caches.delete('ft-api');
  } catch {
    // ignoré
  }
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}
