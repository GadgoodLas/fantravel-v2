// « J'y vais » pour un visiteur sans compte : un prénom suffit.
import { useState, type FormEvent } from 'react';
import { api, ApiError, NetworkError, type GuestPresence, type MatchRoom } from '../api';
import { useI18n } from '../i18n';
import { firstSource } from '../lib/deepLink';
import { ensureGuestToken, forgetGuestToken, guestToken } from '../lib/guest';

interface Props {
  room: MatchRoom;
  matchId: string;
  clubId: string;
  onChange: (state: GuestPresence) => void;
}

export function GuestGoing({ room, matchId, clubId, onChange }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const guest = room.viewer.guest ?? null;

  function explain(err: unknown): string {
    if (err instanceof NetworkError) return t('common.offline');
    if (err instanceof ApiError && err.status === 422) return t('guest.badName');
    if (err instanceof ApiError && err.status === 429) return t('guest.tooMany');
    if (err instanceof ApiError && err.status === 410) return t('guest.claimed');
    return t('guest.refused');
  }

  async function run(action: () => Promise<GuestPresence>) {
    setBusy(true);
    setError(null);
    try {
      onChange(await action());
      setOpen(false);
      return true;
    } catch (err) {
      setError(explain(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function confirm(e: FormEvent) {
    e.preventDefault();
    void run(() => api.guestGoing(matchId, clubId, name, firstSource(), ensureGuestToken(matchId)));
  }

  async function cancel() {
    const token = guestToken(matchId);
    if (!token) return;
    if (await run(() => api.guestCancel(matchId, clubId, token))) forgetGuestToken(matchId);
  }

  if (guest) {
    return (
      <section className="flex flex-col gap-2 rounded-2xl border border-brand bg-brand/15 p-4 text-center">
        <p dir="auto" role="status" className="text-lg font-bold text-sky">
          {guest.firstName} · {t('match.goingActive')}
        </p>
        {error && <p className="text-sm text-danger">{error}</p>}
        <button type="button" disabled={busy} onClick={cancel} className="h-11 text-sm text-muted disabled:opacity-60">
          {t('match.cancel')}
        </button>
      </section>
    );
  }

  // Déjà sur le compte (connexion faite dans un autre navigateur) : rien à redire ici, il suffit de se connecter.
  if (room.viewer.guestClaimed) {
    return <p role="status" className="rounded-2xl border border-brand bg-brand/15 p-4 text-center text-sm font-semibold text-sky">{t('guest.claimed')}</p>;
  }

  // Même limite que le serveur : 3 h après le coup d'envoi.
  if (Date.now() > new Date(room.match.kickoffAt).getTime() + 3 * 3_600_000) return null;

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="h-14 w-full rounded-full bg-brand text-lg font-bold active:bg-brand-strong">
        {t('match.going')}
      </button>
    );
  }

  return (
    <form onSubmit={confirm} className="flex flex-col gap-3 rounded-2xl bg-night-2 p-4">
      <label htmlFor="guest-name" className="font-semibold">
        {t('guest.label')}
      </label>
      <input
        id="guest-name"
        autoFocus
        required
        minLength={2}
        maxLength={30}
        autoComplete="given-name"
        dir="auto"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="h-13 w-full rounded-xl border border-line bg-night px-4 text-base text-white focus:border-sky focus:outline-none"
      />
      <p className="text-xs leading-relaxed text-muted">
        {t('guest.hint')}{' '}
        <a href="/confidentialite.html" target="_blank" rel="noreferrer" className="text-sky underline">
          {t('legal.privacy')}
        </a>
      </p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy || name.trim().length < 2} className="h-13 w-full rounded-full bg-brand text-base font-bold disabled:opacity-60">
        {t('match.going')}
      </button>
      <button type="button" onClick={() => setOpen(false)} className="h-10 text-sm text-muted">
        {t('common.cancel')}
      </button>
    </form>
  );
}
