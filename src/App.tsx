// Point d'entrée de l'interface : onboarding tant qu'il n'est pas fini, puis les 3 onglets.
// Le club choisi est gardé en local tant qu'on n'est pas connecté, puis enregistré
// côté serveur (adhésion au club) dès la connexion.
import { useCallback, useEffect, useState } from 'react';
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
  const { setLocale } = useI18n();
  const { data: session, isPending } = authClient.useSession();
  const userId = session?.user.id ?? null;

  const [clubId, setClubId] = useStoredState<string | null>('ft.clubId', null);
  const [step, setStep] = useStoredState<OnboardingStep>('ft.onboarding', 'club');
  // Vrai pendant « Changer de club » : on ne reprend pas l'ancien club du compte.
  const [changingClub, setChangingClub] = useStoredState<boolean>('ft.changingClub', false);
  const [me, setMe] = useState<Me | null>(null);

  // Profil serveur à chaque connexion ; la langue enregistrée sur le compte s'applique.
  useEffect(() => {
    if (!userId) {
      setMe(null);
      return;
    }
    api
      .me()
      .then((profile) => {
        setMe(profile);
        setLocale(profile.locale);
        // Permission déjà donnée sur cet appareil : l'abonnement suit le compte connecté.
        void syncPush();
      })
      .catch(() => setMe(null));
  }, [userId, setLocale]);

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
      clubId={clubId}
      me={me}
      signedIn={Boolean(userId)}
      onChangeClub={() => {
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
