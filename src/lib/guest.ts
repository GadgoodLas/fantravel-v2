// « J'y vais » sans compte : un jeton aléatoire par match, gardé sur cet appareil seulement.
// Il permet de retrouver ou d'annuler sa présence ; le serveur n'en garde que le hachage.
const key = (matchId: string) => `ft.guest.${matchId}`;
// Stockage indisponible (navigation privée) : le jeton vit le temps de la visite.
const memory = new Map<string, string>();

export function guestToken(matchId: string): string | null {
  try {
    return window.localStorage.getItem(key(matchId)) ?? memory.get(matchId) ?? null;
  } catch {
    return memory.get(matchId) ?? null;
  }
}

export function ensureGuestToken(matchId: string): string {
  const existing = guestToken(matchId);
  if (existing) return existing;
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
  memory.set(matchId, token);
  try {
    window.localStorage.setItem(key(matchId), token);
  } catch {
    // ignoré
  }
  return token;
}

export function forgetGuestToken(matchId: string): void {
  memory.delete(matchId);
  try {
    window.localStorage.removeItem(key(matchId));
  } catch {
    // ignoré
  }
}
