// Onboarding en 3 écrans : club → compte (facultatif) → notifications.
// L'étape est gardée en local : un aller-retour chez Google reprend au bon endroit.
import { useEffect, useState } from 'react';
import { api, type ClubDetail, type ClubSummary, type NextMatch } from '../api';
import { enablePush } from '../lib/push';
import { countPageView } from '../lib/audience';
import { useI18n } from '../i18n';
import { useStoredState } from '../lib/storage';
import { ClubLogo } from './ClubLogo';
import { ClubPicker } from './ClubPicker';
import { LoginOptions } from './LoginOptions';
import { GoingCount } from './GoingCount';

export type OnboardingStep = 'club' | 'account' | 'notifications' | 'done';

interface Props {
  step: OnboardingStep;
  clubId: string | null;
  signedIn: boolean;
  // Changement de club depuis le profil : pas besoin de refaire compte et notifications.
  changingClub: boolean;
  onPickClub: (club: ClubSummary) => void;
  onStep: (step: OnboardingStep) => void;
}

export function Onboarding({ step, clubId, signedIn, changingClub, onPickClub, onStep }: Props) {
  // Connecté pendant l'étape « compte » (retour de Google ou lien magique) : on avance.
  useEffect(() => {
    if (step === 'account' && signedIn) onStep('notifications');
  }, [step, signedIn, onStep]);

  const current = step === 'club' || !clubId ? 'club' : step;
  useEffect(() => {
    countPageView();
  }, [current]);
  const index = current === 'club' ? 1 : current === 'account' ? 2 : 3;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pt-[max(env(safe-area-inset-top),24px)] pb-[max(env(safe-area-inset-bottom),24px)]">
      <Progress index={index} />
      {current === 'club' && (
        <ClubStep
          onPick={(club) => {
            onPickClub(club);
            onStep(changingClub ? 'done' : signedIn ? 'notifications' : 'account');
          }}
        />
      )}
      {current === 'account' && clubId && (
        <AccountStep clubId={clubId} onBack={() => onStep('club')} onSkip={() => onStep('notifications')} />
      )}
      {current === 'notifications' && <NotificationsStep signedIn={signedIn} onDone={() => onStep('done')} />}
    </main>
  );
}

function Progress({ index }: { index: number }) {
  const { t } = useI18n();
  return (
    <div className="mb-8">
      <div className="flex items-center justify-between">
        <span className="text-lg font-bold tracking-wide text-sky">FANTRAVEL</span>
        <span className="text-sm text-muted">{t('onb.step', { n: index })}</span>
      </div>
      <div className="mt-3 flex gap-1.5" aria-hidden="true">
        {[1, 2, 3].map((i) => (
          <span key={i} className={`h-1 flex-1 rounded-full ${i <= index ? 'bg-brand' : 'bg-night-3'}`} />
        ))}
      </div>
    </div>
  );
}

function StepTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <header className="mb-6">
      <h1 className="text-2xl leading-tight font-bold">{title}</h1>
      <p className="mt-2 text-base text-muted">{subtitle}</p>
    </header>
  );
}

function ClubStep({ onPick }: { onPick: (club: ClubSummary) => void }) {
  const { t } = useI18n();
  return (
    <section>
      <StepTitle title={t('onb.club.title')} subtitle={t('onb.club.subtitle')} />
      <ClubPicker onPick={onPick} />
    </section>
  );
}

function AccountStep({ clubId, onBack, onSkip }: { clubId: string; onBack: () => void; onSkip: () => void }) {
  const { t } = useI18n();
  const [club, setClub] = useState<ClubDetail | null>(null);
  // Prochain match : undefined tant qu'il charge, null s'il n'y en a pas.
  const [next, setNext] = useState<NextMatch | null | undefined>(undefined);

  useEffect(() => {
    api.club(clubId).then(setClub).catch(() => setClub(null));
    api.nextMatch(clubId).then(setNext).catch(() => setNext(null));
  }, [clubId]);

  return (
    <section className="flex flex-1 flex-col">
      {club && (
        <div className="mb-6 flex items-center gap-3">
          <ClubLogo name={club.name} url={club.logoUrl} size={56} />
          <button type="button" onClick={onBack} className="text-sm text-sky underline-offset-4 active:underline">
            {t('profile.changeClub')}
          </button>
        </div>
      )}
      <StepTitle title={t('onb.account.title', { club: club?.name ?? '…' })} subtitle={t('onb.account.subtitle')} />
      {next !== null && (next === undefined || next.goingCount !== undefined) && (
        <div className="mb-4">
          <GoingCount count={next?.goingCount} />
        </div>
      )}
      <LoginOptions />
      <button type="button" onClick={onSkip} className="mt-auto h-12 pt-6 text-base text-muted">
        {t('common.later')}
      </button>
    </section>
  );
}

function NotificationsStep({ signedIn, onDone }: { signedIn: boolean; onDone: () => void }) {
  const { t } = useI18n();
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  // Déjà répondu ici : l'onglet Match ne le redemande pas.
  const [, setLater] = useStoredState('ft.notifLater', false);
  const [denied, setDenied] = useState(supported && Notification.permission === 'denied');

  async function allow() {
    if (!supported) return onDone();
    // Connecté : on abonne l'appareil tout de suite. Sinon : permission seulement,
    // l'abonnement se fera à la connexion (on ne peut prévenir qu'un compte).
    const result = signedIn ? await enablePush().catch(() => 'off' as const) : await Notification.requestPermission();
    if (result === 'denied' || result === 'blocked') setDenied(true);
    else onDone();
  }

  return (
    <section className="flex flex-1 flex-col">
      <div className="mb-6 grid size-16 place-items-center rounded-2xl bg-brand/20 text-3xl" aria-hidden="true">
        🔔
      </div>
      <StepTitle title={t('onb.notif.title')} subtitle={t('onb.notif.subtitle')} />
      {!supported && <p className="mb-4 rounded-xl bg-night-2 p-4 text-sm text-muted">{t('onb.notif.unsupported')}</p>}
      {denied && <p className="mb-4 rounded-xl bg-night-2 p-4 text-sm text-muted">{t('onb.notif.denied')}</p>}
      <div className="mt-auto flex flex-col gap-2 pt-6">
        {supported && !denied && (
          <button
            type="button"
            onClick={allow}
            className="h-13 w-full rounded-full bg-brand text-base font-semibold active:bg-brand-strong"
          >
            {t('onb.notif.allow')}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            if (supported && !denied) setLater(true);
            onDone();
          }}
          className="h-12 text-base text-muted"
        >
          {supported && !denied ? t('common.later') : t('common.continue')}
        </button>
      </div>
    </section>
  );
}
