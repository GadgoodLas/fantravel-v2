// Proposition d'activer les notifications, dans l'onglet Match, pour un membre connecté.
// Remplace l'écran d'onboarding quand on est arrivé par un lien ; « Plus tard » ne redemande pas (réglage dans le profil).
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { enablePush, pushState } from '../lib/push';
import { useStoredState } from '../lib/storage';

export function NotifyCard() {
  const { t } = useI18n();
  const [later, setLater] = useStoredState('ft.notifLater', false);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const check = () => {
      pushState()
        .then((s) => alive && setVisible(s === 'off'))
        .catch(() => undefined);
    };
    check();
    // Toute première visite : le service worker prend la main juste après l'affichage.
    navigator.serviceWorker?.addEventListener('controllerchange', check);
    return () => {
      alive = false;
      navigator.serviceWorker?.removeEventListener('controllerchange', check);
    };
  }, []);

  if (later || !visible) return null;

  async function allow() {
    setBusy(true);
    const state = await enablePush().catch(() => 'off' as const);
    setBusy(false);
    if (state !== 'off') setVisible(false);
  }

  return (
    <section aria-labelledby="notify-title" className="rounded-2xl bg-night-2 p-4">
      <h2 id="notify-title" className="font-semibold">🔔 {t('onb.notif.title')}</h2>
      <p className="mt-1 text-sm text-muted">{t('onb.notif.subtitle')}</p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => setLater(true)} className="h-11 flex-1 rounded-full border border-line text-sm">
          {t('common.later')}
        </button>
        <button type="button" disabled={busy} onClick={allow} className="h-11 flex-1 rounded-full bg-brand px-2 text-sm font-semibold disabled:opacity-60">
          {t('onb.notif.allow')}
        </button>
      </div>
    </section>
  );
}
