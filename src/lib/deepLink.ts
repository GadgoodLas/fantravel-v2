import { saveFollowIntent } from './follow';
import { saveIncomingClaim } from './guest';

// Liens partagés, lus une fois à l'ouverture de l'app (avant le premier affichage) :
//   /m/<match>?c=<club>  → un déplacement : club choisi (si aucun), onglet Déplacement, sans passer par l'onboarding ;
//   /c/<club>            → une invitation : club choisi (si aucun), onglet Mon club (?tab=match ou trip : cet onglet) ;
//   ?src=<source>        → d'où vient la visite (vidéo, flyer, partage…), comptée anonymement.
// Un club déjà choisi n'est jamais remplacé en silence. L'adresse est ensuite nettoyée (« / »).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function read(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // stockage indisponible : le lien ouvre simplement l'app
  }
}

export function applyDeepLink(): void {
  const url = new URL(window.location.href);
  const src = url.searchParams.get('src');
  if (src) {
    try {
      window.sessionStorage.setItem('ft.src', src);
      window.sessionStorage.setItem('ft.matchSrc', src);
    } catch {
      // ignoré
    }
    // Première source connue de cet appareil : rattachée au compte s'il est créé ensuite.
    if (!read('ft.firstSrc')) write('ft.firstSrc', src);
  }

  // Retour d'un lien de connexion (?lang=…) : même langue que l'appareil qui l'a demandé.
  const lang = url.searchParams.get('lang');
  if (lang === 'fr' || lang === 'en' || lang === 'nl' || lang === 'bg' || lang === 'ar') write('ft.locale', lang);

  const claim = url.searchParams.get('claim');
  if (claim) saveIncomingClaim(claim);

  // « Préviens-moi » demandé avant la connexion, peut-être dans un autre navigateur (retour de connexion seulement).
  const follow = url.searchParams.get('follow');
  if (follow && lang && UUID.test(follow)) saveFollowIntent(follow);

  const matchLink = url.pathname.match(/^\/m\/([^/]+)\/?$/);
  const clubLink = url.pathname.match(/^\/c\/([^/]+)\/?$/);
  const clubId = matchLink ? url.searchParams.get('c') : clubLink ? clubLink[1] : null;

  if (clubId && UUID.test(clubId)) {
    const newcomer = !read('ft.clubId');
    if (newcomer) write('ft.clubId', clubId);
    // Nouveau venu, ou arrêté en cours d'onboarding : le lien ouvre l'app tout de suite (compte et
    // notifications sont proposés plus tard). Le retour d'un lien de connexion (?lang=…) dans le même
    // navigateur, lui, reprend l'onboarding là où il en était.
    if (newcomer || !lang) write('ft.onboarding', 'done');
  }
  if (matchLink) write('ft.tab', 'trip');
  const tab = url.searchParams.get('tab');
  if (clubLink) write('ft.tab', tab === 'match' || tab === 'trip' ? tab : 'club');

  if (matchLink || clubLink || src || lang || claim) window.history.replaceState(null, '', '/');
}

// Source de la première visite de cet appareil (pour le compte qui sera créé).
export function firstSource(): string | null {
  const src = read('ft.firstSrc');
  return typeof src === 'string' ? src : null;
}

function takeOnce(key: string): string | null {
  try {
    const value = window.sessionStorage.getItem(key);
    if (value) window.sessionStorage.removeItem(key);
    return value;
  } catch {
    return null;
  }
}

// Source de la visite, à transmettre une seule fois (arrivée), puis une fois quand le match s'affiche.
export function takeSource(): string | null {
  return takeOnce('ft.src');
}

export function takeMatchSource(): string | null {
  return takeOnce('ft.matchSrc');
}

// Liens à partager (avec leur source, pour savoir ce qui marche).
// hl = langue de l'aperçu du lien : celle de la personne qui partage (ses amis parlent souvent sa langue).
function previewLang(): string {
  const locale = read('ft.locale');
  return typeof locale === 'string' ? `&hl=${locale}` : '';
}

export function matchShareUrl(matchId: string, clubId: string): string {
  return `${window.location.origin}/m/${matchId}?c=${clubId}&src=partage${previewLang()}`;
}

export function clubInviteUrl(clubId: string): string {
  return `${window.location.origin}/c/${clubId}?src=invitation${previewLang()}`;
}
