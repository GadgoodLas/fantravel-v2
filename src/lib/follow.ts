// « Préviens-moi » touché sans être connecté : retenu sur cet appareil le temps de la connexion.
const KEY = 'ft.followIntent';

export function saveFollowIntent(matchId: string): void {
  try {
    window.localStorage.setItem(KEY, matchId);
  } catch {
    // stockage indisponible : il suffira de toucher le bouton à nouveau
  }
}

export function followIntent(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

// Vrai (une seule fois) si la demande concernait ce match.
export function takeFollowIntent(matchId: string): boolean {
  try {
    if (followIntent() !== matchId) return false;
    window.localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}
