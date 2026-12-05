// « J'y vais » sans compte : un jeton aléatoire par match, gardé sur cet appareil seulement.
// Il permet de retrouver ou d'annuler sa présence ; le serveur n'en garde que le hachage.
const PREFIX = 'ft.guest.';
const key = (matchId: string) => `${PREFIX}${matchId}`;
// Stockage indisponible (navigation privée) : le jeton vit le temps de la visite.
const memory = new Map<string, string>();

function randomHex(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Tous les jetons de cet appareil, par match.
export function guestTokens(): Map<string, string> {
  const all = new Map(memory);
  try {
    for (const k of Object.keys(window.localStorage)) {
      const token = k.startsWith(PREFIX) ? window.localStorage.getItem(k) : null;
      if (token) all.set(k.slice(PREFIX.length), token);
    }
  } catch {
    // ignoré
  }
  return all;
}

// Code de rattachement de cet appareil, porté par le lien de connexion. Le même sert à chaque nouvel envoi :
// le premier email reçu marche aussi. Le serveur ne l'accepte qu'une fois, pendant 30 minutes.
let outgoingCode: string | null = null;
export function claimCode(): string {
  outgoingCode ??= randomHex();
  return outgoingCode;
}

// Code arrivé par le lien de connexion, à utiliser une fois connecté.
const INCOMING = 'ft.claim';
export function saveIncomingClaim(code: string): void {
  if (!/^[0-9a-f]{64}$/.test(code)) return;
  try {
    window.localStorage.setItem(INCOMING, code);
  } catch {
    // ignoré
  }
}

export function incomingClaim(): string | null {
  try {
    return window.localStorage.getItem(INCOMING);
  } catch {
    return null;
  }
}

export function forgetIncomingClaim(): void {
  try {
    window.localStorage.removeItem(INCOMING);
  } catch {
    // ignoré
  }
}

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
  const token = randomHex();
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
