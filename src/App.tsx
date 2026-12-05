// Point d'entrée de l'interface : onboarding tant qu'il n'est pas fini, puis les 3 onglets.
// Le club choisi est gardé en local tant qu'on n'est pas connecté, puis enregistré
// côté serveur (adhésion au club) dès la connexion.
import { firstSource } from './lib/deepLink';
import { forgetGuestToken, forgetIncomingClaim, guestTokens, incomingClaim } from './lib/guest';
import { useCallback, useEffect, useState, useRef } from 'react';
import { syncPush } from './lib/push';
import { api, type ClubSummary, type Me } from './api';
import { authClient } from './authClient';
import { MainTabs } from './components/MainTabs';
import { Onboarding, type OnboardingStep } from './components/Onboarding';
import { I18nProvider, useI18n } from './i18n';
import { useStoredState } from './lib/storage';

export function App() {
  return (
    <I18nProvider>
      <Shell />
    </I18nProvider>
  );
}

function Shell() {
  const { locale } = useI18n();
  // Langue de cet appareil, lue au moment de la connexion (sans relancer le chargement du profil).
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const { data: session, isPending } = authClient.useSession();
  const userId = session?.user.id ?? null;

  const [clubId, setClubId] = useStoredState<string | null>('ft.clubId', null);
  const [step, setStep] = useStoredState<OnboardingStep>('ft.onboarding', 'club');
  // Vrai pendant « Changer de club » : on ne reprend pas l'ancien club du compte.
  const [changingClub, setChangingClub] = useStoredState<boolean>('ft.changingClub', false);
  const [me, setMe] = useState<Me | null>(null);
  // Admin : club consulté sans le rejoindre (le club suivi reste inchangé).
  const [viewClubId, setViewClubId] = useStoredState<string | null>('ft.viewClubId', null);
  const adminViewId = me?.isAdmin && viewClubId && viewClubId !== clubId ? viewClubId : null;

  // Profil serveur à chaque connexion. La langue de l'appareil fait foi et est enregistrée sur le
  // compte (notifications, emails) : un nouveau compte néerlandophone ne repasse pas en français.
  useEffect(() => {
    if (!userId) {
      setMe(null);
      return;
    }
    api
      .me()
      .then((profile) => {
        setMe(profile);
        // Compte tout neuf arrivé par un lien suivi : on note la source (le serveur ne l'accepte qu'une fois).
        const src = firstSource();
        if (src && !profile.source) api.updateMe({ source: src }).catch(() => undefined);
        if (profile.locale !== localeRef.current) {
          api.updateMe({ locale: localeRef.current }).catch(() => undefined);
        }
        // Permission déjà donnée sur cet appareil : l'abonnement suit le compte connecté.
        void syncPush();
      })
      .catch(() => setMe(null));
  }, [userId]);

  // Synchronisation du club : le choix local est enregistré sur le compte ;
  // sur un nouvel appareil, le club du compte est repris.
  useEffect(() => {
    if (!me) return;
    if (clubId && !me.clubs.some((c) => c.id === clubId)) {
      api.joinClub(clubId).then(setMe).catch(() => undefined);
    } else if (!clubId && me.clubs[0] && step === 'club' && !changingClub) {
      setClubId(me.clubs[0].id);
      setStep('notifications');
    }
  }, [me, clubId, setClubId, step, setStep, changingClub]);

  // « J'y vais » donné sans compte (cet appareil, ou celui qui a demandé le lien de connexion) : il passe sur
  // le compte, une fois l'adhésion au club enregistrée. Rechargement du salon ensuite.
  const [claims, setClaims] = useState(0);
  const claiming = useRef(false);
  // Compte et clubs du dernier essai : une présence en attente n'est redemandée que si les clubs du compte changent.
  const claimedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!me || !clubId || claiming.current || !me.clubs.some((c) => c.id === clubId)) return;
    const attempt = `${me.id}:${me.clubs.map((c) => c.id).sort().join(',')}`;
    if (claimedFor.current === attempt) return;
    const tokens = guestTokens();
    const code = incomingClaim();
    if (tokens.size === 0 && !code) return;
    claiming.current = true;
    claimedFor.current = attempt;
    api
      .claimGuest([...tokens.values()], code)
      .then(({ claimed, pending }) => {
        // En attente : présence d'un autre club, gardée pour le jour où le compte le rejoint (jetons et code).
        for (const matchId of tokens.keys()) if (!pending.includes(matchId)) forgetGuestToken(matchId);
        if (pending.length === 0) forgetIncomingClaim();
        if (claimed.length) setClaims((n) => n + 1);
      })
      .catch(() => {
        claimedFor.current = null; // réessayé au prochain chargement du compte
      })
      .finally(() => {
        claiming.current = false;
      });
  }, [me, clubId]);

  const pickClub = useCallback(
    (club: ClubSummary) => {
      setClubId(club.id);
      setChangingClub(false);
    },
    [setClubId, setChangingClub],
  );

  if (isPending) return <Splash />;

  if (step !== 'done' || !clubId) {
    return (
      <Onboarding
        step={step}
        clubId={clubId}
        signedIn={Boolean(userId)}
        changingClub={changingClub}
        onPickClub={pickClub}
        onStep={setStep}
      />
    );
  }

  return (
    <MainTabs
      key={adminViewId ?? clubId}
      clubId={adminViewId ?? clubId}
      adminView={Boolean(adminViewId)}
      onAdminView={setViewClubId}
      me={me}
      claims={claims}
      signedIn={Boolean(userId)}
      onChangeClub={() => {
        setViewClubId(null);
        setChangingClub(true);
        setClubId(null);
        setStep('club');
      }}
    />
  );
}

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <span className="text-lg font-bold tracking-wide text-sky">FANTRAVEL</span>
    </div>
  );
}
