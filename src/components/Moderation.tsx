// Modération dans le profil :
// - VerificationCard : devenir modérateur vérifié (photo de l'abonnement), ou état de la demande ;
// - ReportsPanel : file des signalements du club, pour les modérateurs ;
// - AdminPanel : demandes de vérification à valider, pour l'administrateur de FanTravel.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type PendingVerification, type ReportItem, type VerificationState } from '../api';
import { useI18n } from '../i18n';
import { describeError } from '../lib/errors';
import { prepareImage } from '../lib/image';
import { Avatar } from './Avatar';

function formatDate(iso: string, locale: string) {
  return new Date(iso).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function VerificationCard({ clubId, onOpenReports }: { clubId: string; onOpenReports: () => void }) {
  const { t, locale } = useI18n();
  const [state, setState] = useState<VerificationState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setState(null);
    api.verification(clubId).then(setState).catch(() => setState(null));
  }, [clubId]);

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const image = await prepareImage(file);
      await api.sendVerificationProof(clubId, image);
      setState((s) => (s ? { ...s, status: 'pending' } : s));
    } catch (err) {
      setError(describeError(err, t));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  if (!state) return null;

  if (state.status === 'approved') {
    return (
      <div className="flex flex-col gap-3 rounded-2xl bg-night-2 p-4">
        <p className="text-sm">
          🛡️ {t('verify.approved', { date: state.verifiedUntil ? formatDate(state.verifiedUntil, locale) : '' })}
        </p>
        <button type="button" onClick={onOpenReports} className="h-11 rounded-full bg-night-3 text-sm font-medium">
          {t('reports.open')}
        </button>
      </div>
    );
  }

  if (state.status === 'pending') {
    return <p className="rounded-2xl bg-night-2 p-4 text-sm text-muted">⏳ {t('verify.pending')}</p>;
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-night-2 p-4">
      <p className="text-sm font-semibold">{t('verify.title')}</p>
      <p className="text-sm text-muted">{t('verify.explain')}</p>
      {state.status === 'rejected' && <p className="text-sm text-danger">{t('verify.rejected')}</p>}
      {state.uploadsEnabled ? (
        <>
          <input ref={input} type="file" accept="image/*" className="sr-only" id="proof-input" onChange={(e) => upload(e.target.files?.[0])} />
          <label
            htmlFor="proof-input"
            aria-disabled={busy}
            className={`flex h-11 cursor-pointer items-center justify-center rounded-full bg-brand text-sm font-semibold active:bg-brand-strong ${busy ? 'pointer-events-none opacity-60' : ''}`}
          >
            {busy ? t('verify.sending') : t('verify.send')}
          </label>
          <p className="text-xs text-muted">{t('verify.privacy')}</p>
        </>
      ) : (
        <p className="text-xs text-muted">{t('verify.unavailable')}</p>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}

export function ReportsPanel({ clubId, onBack }: { clubId: string; onBack: () => void }) {
  const { t, relativeTime, locale } = useI18n();
  const [items, setItems] = useState<ReportItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api
      .reports(clubId)
      .then(setItems)
      .catch((err) => setError(describeError(err, t)));
  }, [clubId, t]);
  useEffect(load, [load]);

  async function resolve(item: ReportItem, action: 'remove' | 'dismiss') {
    try {
      await api.resolveReport(item.type, item.id, action);
      setItems((list) => list?.filter((x) => !(x.type === item.type && x.id === item.id)) ?? null);
    } catch (err) {
      setError(describeError(err, t));
    }
  }

  async function mute(item: ReportItem, hours: 0 | 24 | 168) {
    try {
      const { mutedUntil } = await api.muteMember(clubId, item.author.id, hours);
      setItems((list) => list?.map((x) => (x.author.id === item.author.id ? { ...x, author: { ...x.author, mutedUntil } } : x)) ?? null);
    } catch (err) {
      setError(describeError(err, t));
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <button type="button" onClick={onBack} className="self-start py-2 text-sm text-sky">
        ← {t('common.back')}
      </button>
      <h3 className="text-lg font-bold">{t('reports.title')}</h3>
      {error && <p className="text-sm text-danger">{error}</p>}
      {items === null && !error && <div className="h-24 animate-pulse rounded-2xl bg-night-2" aria-hidden="true" />}
      {items?.length === 0 && <p className="py-6 text-center text-sm text-muted">{t('reports.empty')}</p>}
      {items?.map((item) => (
        <article key={`${item.type}:${item.id}`} className="flex flex-col gap-3 rounded-2xl bg-night-2 p-4">
          <header className="flex items-center gap-2">
            <Avatar name={item.author.name} image={item.author.image} size={28} />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{item.author.name}</span>
            <span className="shrink-0 rounded-full bg-red-600/20 px-2 py-0.5 text-xs text-danger">
              {t(`reports.type.${item.type}`)} · {t('reports.count', { count: String(item.count) })}
            </span>
          </header>
          {item.body && <p className="text-sm break-words whitespace-pre-wrap">{item.body}</p>}
          {item.imageUrl && <img src={item.imageUrl} alt="" className="max-h-60 rounded-xl object-cover" />}
          {item.reasons.length > 0 && (
            <ul className="flex flex-col gap-1 text-xs text-muted">
              {item.reasons.map((r, i) => (
                <li key={i}>« {r} »</li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted">{t('reports.since', { time: relativeTime(item.firstReportedAt) })}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => resolve(item, 'remove')} className="h-10 rounded-full bg-red-600 text-sm font-semibold text-white">
              {t('reports.remove')}
            </button>
            <button type="button" onClick={() => resolve(item, 'dismiss')} className="h-10 rounded-full bg-night-3 text-sm">
              {t('reports.dismiss')}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3 text-xs">
            {item.author.mutedUntil ? (
              <>
                <span className="flex-1 text-muted">{t('reports.mutedUntil', { date: new Date(item.author.mutedUntil).toLocaleString(locale === 'fr' ? 'fr-FR' : 'en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) })}</span>
                <button type="button" onClick={() => mute(item, 0)} className="h-9 px-2 text-sky">
                  {t('reports.unmute')}
                </button>
              </>
            ) : (
              <>
                <span className="flex-1 text-muted">{t('reports.mute')}</span>
                <button type="button" onClick={() => mute(item, 24)} className="h-9 rounded-full bg-night-3 px-3">
                  24 h
                </button>
                <button type="button" onClick={() => mute(item, 168)} className="h-9 rounded-full bg-night-3 px-3">
                  {t('reports.week')}
                </button>
              </>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

export function AdminPanel({ onBack }: { onBack: () => void }) {
  const { t, relativeTime } = useI18n();
  const [items, setItems] = useState<PendingVerification[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .pendingVerifications()
      .then(setItems)
      .catch((err) => setError(describeError(err, t)));
  }, [t]);

  async function decide(item: PendingVerification, approve: boolean) {
    try {
      await api.decideVerification(item.id, approve);
      setItems((list) => list?.filter((x) => x.id !== item.id) ?? null);
    } catch (err) {
      setError(describeError(err, t));
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <button type="button" onClick={onBack} className="self-start py-2 text-sm text-sky">
        ← {t('common.back')}
      </button>
      <h3 className="text-lg font-bold">{t('admin.title')}</h3>
      <p className="text-sm text-muted">{t('admin.explain')}</p>
      {error && <p className="text-sm text-danger">{error}</p>}
      {items === null && !error && <div className="h-24 animate-pulse rounded-2xl bg-night-2" aria-hidden="true" />}
      {items?.length === 0 && <p className="py-6 text-center text-sm text-muted">{t('admin.empty')}</p>}
      {items?.map((item) => (
        <article key={item.id} className="flex flex-col gap-3 rounded-2xl bg-night-2 p-4">
          <header className="flex items-center gap-2">
            <Avatar name={item.user.name} image={item.user.image} size={32} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{item.user.name || '—'}</p>
              <p className="truncate text-xs text-muted">{item.user.email}</p>
            </div>
          </header>
          <p className="text-sm">
            {item.club.name} · <span className="text-muted">{relativeTime(item.createdAt)}</span>
          </p>
          {item.proofUrl ? (
            <a href={item.proofUrl} target="_blank" rel="noreferrer">
              <img src={item.proofUrl} alt={t('admin.proofAlt')} className="max-h-80 w-full rounded-xl bg-night-3 object-contain" />
            </a>
          ) : (
            <p className="text-sm text-danger">{t('admin.noProof')}</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => decide(item, true)} className="h-11 rounded-full bg-brand text-sm font-semibold">
              {t('admin.approve')}
            </button>
            <button type="button" onClick={() => decide(item, false)} className="h-11 rounded-full bg-night-3 text-sm">
              {t('admin.reject')}
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}
