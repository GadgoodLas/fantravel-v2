// Panneau du profil : identité, langue, club, déconnexion (ou connexion).
import { useEffect, useRef, useState } from 'react';
import { api, type ClubDetail, type Me } from '../api';
import { authClient } from '../authClient';
import { useI18n, type Locale, LOCALES, LOCALE_NAMES } from '../i18n';
import { clearOfflineData } from '../lib/offline';
import { describeError } from '../lib/errors';
import { disablePush, enablePush, pushState, type PushState } from '../lib/push';
import { ClubLogo } from './ClubLogo';
import { LoginOptions } from './LoginOptions';
import { GoingCount } from './GoingCount';
import { AdminPanel, ReportsPanel, VerificationCard } from './Moderation';
import { FeedbackForm } from './FeedbackForm';
import { ClubPicker } from './ClubPicker';

interface Props {
  me: Me | null;
  signedIn: boolean;
  // Nombre public du prochain match ; null : pas de match à venir.
  goingCount?: number | null;
  club: ClubDetail | null;
  onClose: () => void;
  onChangeClub: () => void;
  onAdminView: (clubId: string | null) => void;
  focus?: 'moderation' | null;
}

export function ProfileSheet({ me, signedIn, club, goingCount = null, onClose, onChangeClub, onAdminView, focus = null }: Props) {
  const moderationRef = useRef<HTMLElement>(null);
  // Ouvert depuis « Deviens modérateur » : on amène la partie Modération à l'écran.
  useEffect(() => {
    if (focus === 'moderation' && signedIn) moderationRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [focus, signedIn, club]);
  const { t, locale, setLocale } = useI18n();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const [view, setView] = useState<'main' | 'reports' | 'admin' | 'viewClub'>('main');
  const [deleting, setDeleting] = useState<'closed' | 'confirm' | 'busy'>('closed');
  const [deleteWord, setDeleteWord] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function deleteAccount() {
    setDeleting('busy');
    setDeleteError(null);
    try {
      await disablePush().catch(() => undefined);
      await api.deleteAccount(deleteWord.trim());
      await clearOfflineData();
      await authClient.signOut().catch(() => undefined);
      window.location.assign('/');
    } catch (err) {
      setDeleteError(describeError(err, t));
      setDeleting('confirm');
    }
  }
  const [push, setPush] = useState<PushState | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  useEffect(() => {
    if (signedIn) pushState().then(setPush).catch(() => setPush('unsupported'));
  }, [signedIn]);

  async function togglePush() {
    setPushBusy(true);
    try {
      if (push === 'on') {
        await disablePush();
        setPush('off');
      } else {
        setPush(await enablePush());
      }
    } catch {
      setPush(await pushState().catch(() => 'unsupported' as const));
    } finally {
      setPushBusy(false);
    }
  }

  function changeLocale(next: Locale) {
    setLocale(next);
    if (signedIn) api.updateMe({ locale: next }).catch(() => undefined);
  }

  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-black/60" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('profile.title')}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-night px-5 pt-3 pb-[max(env(safe-area-inset-bottom),20px)]"
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" aria-hidden="true" />
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-xl font-bold">{t('profile.title')}</h2>
          <button type="button" onClick={onClose} className="h-10 px-2 text-sky">
            {t('common.close')}
          </button>
        </div>

        {view === 'reports' && club && <ReportsPanel clubId={club.id} onBack={() => setView('main')} />}
        {view === 'admin' && <AdminPanel onBack={() => setView('main')} />}
        {view === 'viewClub' && (
          <div className="flex flex-col gap-3">
            <button type="button" onClick={() => setView('main')} className="h-10 self-start text-sm text-sky">
              ← {t('common.back')}
            </button>
            <p className="text-sm text-muted">{t('admin.viewPick')}</p>
            <ClubPicker onPick={(picked) => onAdminView(picked.id)} />
          </div>
        )}
        {view === 'main' && (
          <>

        {signedIn && me ? (
          <div className="mb-6 flex items-center gap-3">
            {me.image ? (
              <img src={me.image} alt="" referrerPolicy="no-referrer" className="size-12 rounded-full" />
            ) : (
              <span className="grid size-12 place-items-center rounded-full bg-night-3 text-lg font-semibold text-sky">
                {(me.name || me.email).slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              {me.name && <p className="truncate font-semibold">{me.name}</p>}
              <p className="truncate text-sm text-muted">{me.email}</p>
            </div>
          </div>
        ) : (
          <div className="mb-6">
            <p className="mb-3 font-semibold">{t('profile.signin')}</p>
            {goingCount !== null && (
              <div className="mb-3">
                <GoingCount count={goingCount} />
              </div>
            )}
            <LoginOptions />
          </div>
        )}

        <section className="mb-6">
          <h3 className="mb-2 text-sm font-semibold tracking-wide text-muted uppercase">{t('profile.club')}</h3>
          <div className="flex items-center gap-3 rounded-2xl bg-night-2 p-3">
            {club && <ClubLogo name={club.name} url={club.logoUrl} size={36} />}
            <span className="flex-1 truncate font-medium">{club?.name ?? ''}</span>
            <button type="button" onClick={onChangeClub} className="h-10 px-2 text-sm text-sky">
              {t('profile.changeClub')}
            </button>
          </div>
        </section>

        <section className="mb-6">
          <h3 className="mb-2 text-sm font-semibold tracking-wide text-muted uppercase">{t('profile.language')}</h3>
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-night-2 p-1" role="radiogroup">
            {LOCALES.map((l) => (
              <button
                key={l}
                type="button"
                role="radio"
                aria-checked={locale === l}
                onClick={() => changeLocale(l)}
                className={`h-11 rounded-xl font-medium ${locale === l ? 'bg-brand text-white' : 'text-muted'}`}
              >
                {LOCALE_NAMES[l]}
              </button>
            ))}
          </div>
        </section>

        {signedIn && club && (
          <section ref={moderationRef} className="mb-6 scroll-mt-4">
            <h3 className="mb-2 text-sm font-semibold tracking-wide text-muted uppercase">{t('profile.moderation')}</h3>
            <VerificationCard clubId={club.id} onOpenReports={() => setView('reports')} />
            {me?.isAdmin && (
              <button type="button" onClick={() => setView('admin')} className="mt-2 h-11 w-full rounded-full border border-line text-sm">
                🛡️ {t('profile.admin')}
              </button>
            )}
            {me?.isAdmin && (
              <button type="button" onClick={() => setView('viewClub')} className="mt-2 h-11 w-full rounded-full border border-line text-sm">
                🔭 {t('admin.viewClub')}
              </button>
            )}
          </section>
        )}

        {signedIn && push && (
          <section className="mb-6">
            <h3 className="mb-2 text-sm font-semibold tracking-wide text-muted uppercase">{t('profile.notifications')}</h3>
            <div className="flex items-center gap-3 rounded-2xl bg-night-2 p-3">
              <p className="flex-1 text-sm text-muted">
                {push === 'on'
                  ? t('profile.notif.on')
                  : push === 'blocked'
                    ? t('onb.notif.denied')
                    : push === 'unsupported'
                      ? t('profile.notif.unsupported')
                      : t('profile.notif.off')}
              </p>
              {(push === 'on' || push === 'off') && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={push === 'on'}
                  aria-label={t('profile.notifications')}
                  disabled={pushBusy}
                  onClick={togglePush}
                  className={`relative h-8 w-14 shrink-0 rounded-full transition-colors disabled:opacity-60 ${push === 'on' ? 'bg-brand' : 'bg-line'}`}
                >
                  <span className={`absolute top-1 size-6 rounded-full bg-white transition-all ${push === 'on' ? 'start-7' : 'start-1'}`} />
                </button>
              )}
            </div>
          </section>
        )}

        {signedIn && (
          <section className="mb-6">
            <h3 className="mb-2 text-sm font-semibold tracking-wide text-muted uppercase">{t('profile.data')}</h3>
            <div className="flex flex-col gap-2 rounded-2xl bg-night-2 p-3">
              <a href="/api/me/export" download className="flex h-11 items-center justify-center rounded-full bg-night-3 text-sm">
                {t('profile.data.export')}
              </a>
              {deleting === 'closed' ? (
                <button type="button" onClick={() => setDeleting('confirm')} className="h-11 text-sm text-danger">
                  {t('profile.data.delete')}
                </button>
              ) : (
                <div className="flex flex-col gap-2 pt-1">
                  <p className="text-sm text-muted">{t('profile.data.deleteExplain')}</p>
                  <input
                    value={deleteWord}
                    onChange={(e) => setDeleteWord(e.target.value)}
                    aria-label={t('profile.data.delete')}
                    autoCapitalize="characters"
                    className="h-11 rounded-xl border border-line bg-night px-3 text-base text-white focus:border-sky focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => setDeleting('closed')} className="h-11 rounded-full bg-night-3 text-sm">
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={deleting === 'busy' || deleteWord.trim() !== t('profile.data.deleteWord')}
                      onClick={deleteAccount}
                      className="h-11 rounded-full bg-red-600 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {t('profile.data.deleteConfirm')}
                    </button>
                  </div>
                  {deleteError && <p className="text-sm text-danger">{deleteError}</p>}
                </div>
              )}
            </div>
          </section>
        )}

        {signedIn && (
          <button
            type="button"
            onClick={async () => {
              // Désabonner avant de se déconnecter : l'appareil ne doit plus recevoir les notifications du compte.
              await disablePush().catch(() => undefined);
              await authClient.signOut();
              await clearOfflineData();
              onClose();
            }}
            className="h-12 w-full rounded-full border border-line text-base text-danger"
          >
            {t('profile.logout')}
          </button>
        )}
        <section className="mt-6">
          <FeedbackForm clubName={club?.name ?? null} />
        </section>
        <p className="mt-6 flex justify-center gap-4 text-xs text-muted">
          <a href="/conditions.html" target="_blank" rel="noreferrer" className="underline">
            {t('legal.terms')}
          </a>
          <a href="/confidentialite.html" target="_blank" rel="noreferrer" className="underline">
            {t('legal.privacy')}
          </a>
        </p>
          </>
        )}
      </div>
    </div>
  );
}
