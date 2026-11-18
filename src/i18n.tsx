import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useStoredState } from './lib/storage';

export type Locale = 'fr' | 'en';

const fr = {
  'app.tagline': 'Les supporters de ton club, le jour du match.',
  'common.later': 'Plus tard',
  'common.continue': 'Continuer',
  'common.back': 'Retour',
  'common.close': 'Fermer',
  'common.error': 'Une erreur est survenue. Réessaie dans un instant.',
  'onb.step': 'Étape {n} sur 3',
  'onb.club.title': 'Quel est ton club ?',
  'onb.club.subtitle': 'On te connecte aux supporters du même club.',
  'onb.account.title': 'Rejoins les supporters de {club}',
  'onb.account.subtitle': 'Lire est libre. Un compte sert à poster, réagir et écrire dans le salon du match.',
  'onb.notif.title': 'Ne rate pas le rendez-vous',
  'onb.notif.subtitle':
    "On te prévient quand le point de rendez-vous est fixé et quand le salon du match s'anime. Rien d'autre.",
  'onb.notif.allow': 'Activer les notifications',
  'onb.notif.unsupported':
    "Ce navigateur ne gère pas les notifications. Tu pourras les activer depuis l'app installée.",
  'onb.notif.denied': 'Notifications bloquées : tu pourras les autoriser dans les réglages du navigateur.',
  'club.search.label': 'Rechercher un club',
  'club.search.placeholder': 'Ex. Zamalek, Flamengo, Marseille…',
  'club.search.empty': 'Aucun club trouvé avec ce nom.',
  'club.search.hint': 'Clubs engagés en coupes d’Europe, en CAF et en CONMEBOL cette saison.',
  'club.members.zero': 'Sois le premier supporter sur FanTravel',
  'club.members.one': '1 supporter sur FanTravel',
  'club.members.many': '{n} supporters sur FanTravel',
  'auth.google': 'Continuer avec Google',
  'auth.or': 'ou',
  'auth.email.label': 'Recevoir un lien par email',
  'auth.email.placeholder': 'ton@email.com',
  'auth.email.send': 'Envoyer le lien',
  'auth.email.sending': 'Envoi…',
  'auth.email.sent': 'Lien envoyé à {email}. Ouvre-le sur cet appareil dans les 10 minutes.',
  'auth.email.error': "L'email n'a pas pu partir. Vérifie l'adresse et réessaie.",
  'tabs.club': 'Mon club',
  'tabs.match': 'Match',
  'tabs.trip': 'Déplacement',
  'match.next': 'Prochain match',
  'match.none': 'Aucun match à venir dans les coupes suivies.',
  'match.live': 'En cours',
  'match.going': "J'y vais",
  'match.soon': 'Le salon du match, la liste des présents et le point de rendez-vous arrivent bientôt.',
  'feed.title': 'Le fil du club',
  'feed.empty': 'Aucun post pour l’instant. Lance la discussion !',
  'feed.error': 'Impossible de charger le fil.',
  'feed.retry': 'Réessayer',
  'feed.loadMore': 'Voir plus',
  'feed.new': 'Poster',
  'feed.signinToPost': 'Connecte-toi pour poster, réagir et commenter.',
  'feed.notMember': 'Rejoins {club} pour poster dans ce fil.',
  'feed.composer.title': 'Nouveau post',
  'feed.composer.placeholder': 'Quoi de neuf côté {club} ?',
  'feed.composer.publish': 'Publier',
  'feed.composer.publishing': 'Publication…',
  'feed.delete': 'Supprimer',
  'feed.photo.add': 'Ajouter une photo',
  'feed.photo.remove': 'Retirer la photo',
  'feed.photo.preparing': 'Préparation de la photo…',
  'feed.photo.error': 'Cette photo n’a pas pu être préparée. Essaie une autre image.',
  'feed.photo.alt': 'Photo partagée par {name}',
  'feed.deleteConfirm': 'Supprimer définitivement ce post ?',
  'feed.react': 'Réagir avec un ballon',
  'feed.comments.zero': 'Commenter',
  'feed.comments.one': '1 commentaire',
  'feed.comments.many': '{n} commentaires',
  'comment.placeholder': 'Ton commentaire…',
  'comment.send': 'Envoyer',
  'comment.deleteConfirm': 'Supprimer ce commentaire ?',
  'time.now': 'à l’instant',
  'trip.home': 'Match à domicile',
  'trip.away': 'Déplacement à {place}',
  'trip.awayNoPlace': 'Match à l’extérieur',
  'trip.soon':
    'La fiche du stade (accès, porte visiteurs, horaires, objets interdits), disponible hors-ligne, arrive bientôt.',
  'profile.title': 'Profil',
  'profile.signin': 'Connecte-toi pour participer',
  'profile.language': 'Langue',
  'profile.club': 'Mon club',
  'profile.changeClub': 'Changer de club',
  'profile.logout': 'Se déconnecter',
  'profile.open': 'Ouvrir le profil',
};

type Key = keyof typeof fr;

const en: Record<Key, string> = {
  'app.tagline': 'Your club’s fans, on match day.',
  'common.later': 'Later',
  'common.continue': 'Continue',
  'common.back': 'Back',
  'common.close': 'Close',
  'common.error': 'Something went wrong. Try again in a moment.',
  'onb.step': 'Step {n} of 3',
  'onb.club.title': 'Which club do you support?',
  'onb.club.subtitle': 'We connect you with fans of the same club.',
  'onb.account.title': 'Join the {club} fans',
  'onb.account.subtitle': 'Reading is free. An account lets you post, react and chat in the match room.',
  'onb.notif.title': 'Don’t miss the meetup',
  'onb.notif.subtitle': 'We’ll tell you when the meeting point is set and when the match room comes alive. Nothing else.',
  'onb.notif.allow': 'Turn on notifications',
  'onb.notif.unsupported': 'This browser doesn’t support notifications. You can turn them on from the installed app.',
  'onb.notif.denied': 'Notifications are blocked: you can allow them in your browser settings.',
  'club.search.label': 'Search for a club',
  'club.search.placeholder': 'e.g. Zamalek, Flamengo, Marseille…',
  'club.search.empty': 'No club found with that name.',
  'club.search.hint': 'Clubs playing in European, CAF and CONMEBOL cups this season.',
  'club.members.zero': 'Be the first fan on FanTravel',
  'club.members.one': '1 fan on FanTravel',
  'club.members.many': '{n} fans on FanTravel',
  'auth.google': 'Continue with Google',
  'auth.or': 'or',
  'auth.email.label': 'Get a sign-in link by email',
  'auth.email.placeholder': 'you@email.com',
  'auth.email.send': 'Send the link',
  'auth.email.sending': 'Sending…',
  'auth.email.sent': 'Link sent to {email}. Open it on this device within 10 minutes.',
  'auth.email.error': 'The email could not be sent. Check the address and try again.',
  'tabs.club': 'My club',
  'tabs.match': 'Match',
  'tabs.trip': 'Away trip',
  'match.next': 'Next match',
  'match.none': 'No upcoming match in the tracked cups.',
  'match.live': 'Live',
  'match.going': 'I’m going',
  'match.soon': 'The match room, who’s there and the meeting point are coming soon.',
  'feed.title': 'Club feed',
  'feed.empty': 'No posts yet. Start the conversation!',
  'feed.error': 'Couldn’t load the feed.',
  'feed.retry': 'Try again',
  'feed.loadMore': 'Load more',
  'feed.new': 'Post',
  'feed.signinToPost': 'Sign in to post, react and comment.',
  'feed.notMember': 'Join {club} to post in this feed.',
  'feed.composer.title': 'New post',
  'feed.composer.placeholder': 'What’s new with {club}?',
  'feed.composer.publish': 'Publish',
  'feed.composer.publishing': 'Publishing…',
  'feed.delete': 'Delete',
  'feed.photo.add': 'Add a photo',
  'feed.photo.remove': 'Remove photo',
  'feed.photo.preparing': 'Preparing photo…',
  'feed.photo.error': 'This photo couldn’t be prepared. Try another image.',
  'feed.photo.alt': 'Photo shared by {name}',
  'feed.deleteConfirm': 'Delete this post for good?',
  'feed.react': 'React with a ball',
  'feed.comments.zero': 'Comment',
  'feed.comments.one': '1 comment',
  'feed.comments.many': '{n} comments',
  'comment.placeholder': 'Your comment…',
  'comment.send': 'Send',
  'comment.deleteConfirm': 'Delete this comment?',
  'time.now': 'just now',
  'trip.home': 'Home match',
  'trip.away': 'Away trip to {place}',
  'trip.awayNoPlace': 'Away match',
  'trip.soon': 'The stadium guide (access, away gate, opening times, banned items), available offline, is coming soon.',
  'profile.title': 'Profile',
  'profile.signin': 'Sign in to take part',
  'profile.language': 'Language',
  'profile.club': 'My club',
  'profile.changeClub': 'Change club',
  'profile.logout': 'Sign out',
  'profile.open': 'Open profile',
};

const dictionaries: Record<Locale, Record<Key, string>> = { fr, en };

function detectLocale(): Locale {
  try {
    return navigator.language.toLowerCase().startsWith('fr') ? 'fr' : 'en';
  } catch {
    return 'fr';
  }
}

interface I18nValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: Key, vars?: Record<string, string | number>) => string;
  // « il y a 5 min », « hier »… ; au-delà d'une semaine, la date.
  relativeTime: (date: string | Date) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useStoredState<Locale>('ft.locale', detectLocale());

  const setLocale = useCallback(
    (next: Locale) => {
      setLocaleState(next);
      document.documentElement.lang = next;
    },
    [setLocaleState],
  );

  const t = useCallback(
    (key: Key, vars?: Record<string, string | number>) => {
      let text = dictionaries[locale][key] ?? fr[key];
      if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
      return text;
    },
    [locale],
  );

  const relativeTime = useCallback(
    (date: string | Date) => {
      const then = new Date(date).getTime();
      const seconds = Math.round((then - Date.now()) / 1000);
      if (Math.abs(seconds) < 45) return dictionaries[locale]['time.now'];
      const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
      const minutes = Math.round(seconds / 60);
      if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute');
      const hours = Math.round(minutes / 60);
      if (Math.abs(hours) < 24) return rtf.format(hours, 'hour');
      const days = Math.round(hours / 24);
      if (Math.abs(days) < 7) return rtf.format(days, 'day');
      return new Date(date).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short' });
    },
    [locale],
  );

  const value = useMemo(() => ({ locale, setLocale, t, relativeTime }), [locale, setLocale, t, relativeTime]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n doit être utilisé dans <I18nProvider>.');
  return value;
}
