// Modération dans le profil :
// - VerificationCard : devenir modérateur vérifié (photo de l'abonnement), ou état de la demande ;
// - ReportsPanel : file des signalements du club, pour les modérateurs ;
// - AdminPanel : demandes de vérification à valider, pour l'administrateur de FanTravel.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type AdminStats, type FeedbackItem, type ModeratorSummary, type PeerModerator, type PeerRequest, type PendingVerification, type ReportItem, type VerificationState } from '../api';
import { useI18n, dateLocale, type Locale } from '../i18n';
import { describeError } from '../lib/errors';
import { prepareImage } from '../lib/image';
import { Avatar } from './Avatar';

function formatDate(iso: string, locale: Locale) {
  return new Date(iso).toLocaleDateString(dateLocale(locale), { day: 'numeric', month: 'long', year: 'numeric' });
}

export function VerificationCard({ clubId, onOpenReports }: { clubId: string; onOpenReports: () => void }) {
  const { t, locale } = useI18n();
  const [state, setState] = useState<VerificationState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [declaredName, setDeclaredName] = useState('');
  const [charterOk, setCharterOk] = useState(false);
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
      await api.sendVerificationProof(clubId, image, declaredName.trim(), state?.challengeCode ?? '', state?.charterVersion ?? 0);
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
          🛡️ {state.admin ? t('verify.adminEverywhere') : t('verify.approved', { date: state.verifiedUntil ? formatDate(state.verifiedUntil, locale) : '' })}
        </p>
        <button type="button" onClick={onOpenReports} className="h-11 rounded-full bg-night-3 text-sm font-medium">
          {t('reports.open')}
        </button>
        <a href="/charte-moderateurs.html" target="_blank" rel="noreferrer" className="text-center text-sm text-sky underline">
          {t('verify.charter.read')}
        </a>
        {!state.admin && <ClubPeers clubId={clubId} />}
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
          <ol className="flex list-decimal flex-col gap-2 ps-5 text-sm text-muted">
            <li>
              {t('verify.step.code')}
              <span className="mt-1 block w-fit rounded-lg bg-night px-3 py-1.5 font-mono text-lg font-bold tracking-widest text-white select-all">
                {state.challengeCode}
              </span>
            </li>
            <li>{t('verify.step.photo')}</li>
            <li>{t('verify.step.name')}</li>
          </ol>
          <label htmlFor="declared-name" className="sr-only">
            {t('verify.namePlaceholder')}
          </label>
          <input
            id="declared-name"
            value={declaredName}
            maxLength={80}
            autoComplete="name"
            onChange={(e) => setDeclaredName(e.target.value)}
            placeholder={t('verify.namePlaceholder')}
            className="h-11 rounded-xl border border-line bg-night px-3 text-base text-white placeholder:text-muted focus:border-sky focus:outline-none"
          />
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={charterOk}
              onChange={(e) => setCharterOk(e.target.checked)}
              className="mt-0.5 size-5 shrink-0 accent-brand"
            />
            <span>
              {t('verify.charter.before')}{' '}
              <a href="/charte-moderateurs.html" target="_blank" rel="noreferrer" className="text-sky underline">
                {t('verify.charter.link')}
              </a>
            </span>
          </label>
          <input ref={input} type="file" accept="image/*" className="sr-only" id="proof-input" onChange={(e) => upload(e.target.files?.[0])} />
          <label
            htmlFor="proof-input"
            aria-disabled={busy || declaredName.trim().length < 2 || !charterOk}
            className={`flex h-11 cursor-pointer items-center justify-center rounded-full bg-brand text-sm font-semibold active:bg-brand-strong ${busy || declaredName.trim().length < 2 || !charterOk ? 'pointer-events-none opacity-50' : ''}`}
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

// File des signalements : d'un club (modérateurs), ou de tous les clubs (administrateur, clubId absent).
export function ReportsPanel({ clubId, onBack }: { clubId?: string; onBack?: () => void }) {
  const { t, relativeTime, locale } = useI18n();
  const [items, setItems] = useState<ReportItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    (clubId ? api.reports(clubId) : api.allReports())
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
      const { mutedUntil } = await api.muteMember(item.clubId, item.author.id, hours);
      setItems(
        (list) =>
          list?.map((x) => (x.author.id === item.author.id && x.clubId === item.clubId ? { ...x, author: { ...x.author, mutedUntil } } : x)) ?? null,
      );
    } catch (err) {
      setError(describeError(err, t));
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {onBack && (
        <>
          <button type="button" onClick={onBack} className="self-start py-2 text-sm text-sky">
            ← {t('common.back')}
          </button>
          <h3 className="text-lg font-bold">{t('reports.title')}</h3>
        </>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
      {items === null && !error && <div className="h-24 animate-pulse rounded-2xl bg-night-2" aria-hidden="true" />}
      {items?.length === 0 && <p className="py-6 text-center text-sm text-muted">{t('reports.empty')}</p>}
      {items?.map((item) => (
        <article key={`${item.type}:${item.id}`} className="flex flex-col gap-3 rounded-2xl bg-night-2 p-4">
          <header className="flex items-center gap-2">
            <Avatar name={item.author.name} image={item.author.image} size={28} />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">
              {item.author.name}
              {!clubId && <span className="block truncate text-xs font-normal text-muted">{item.clubName}</span>}
            </span>
            <span className="shrink-0 rounded-full bg-red-600/20 px-2 py-0.5 text-xs text-danger">
              {t(`reports.type.${item.type}`)} · {t('reports.count', { count: String(item.count) })}
            </span>
          </header>
          {item.body && <p dir="auto" className="text-sm break-words whitespace-pre-wrap">{item.body}</p>}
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
                <span className="flex-1 text-muted">{t('reports.mutedUntil', { date: new Date(item.author.mutedUntil).toLocaleString(dateLocale(locale), { weekday: 'short', hour: '2-digit', minute: '2-digit' }) })}</span>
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
  const { t } = useI18n();
  const [tab, setTab] = useState<'stats' | 'requests' | 'reports' | 'moderators' | 'feedback'>('stats');
  return (
    <div className="flex flex-col gap-3">
      <button type="button" onClick={onBack} className="self-start py-2 text-sm text-sky">
        ← {t('common.back')}
      </button>
      <h3 className="text-lg font-bold">{t('admin.title')}</h3>
      <div className="grid grid-cols-5 gap-1 rounded-2xl bg-night-2 p-1" role="tablist">
        {(['stats', 'requests', 'reports', 'moderators', 'feedback'] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`h-10 rounded-xl px-0.5 text-[11px] font-medium ${tab === k ? 'bg-brand text-white' : 'text-muted'}`}
          >
            {t(
              k === 'stats'
                ? 'admin.tab.stats'
                : k === 'requests'
                ? 'admin.tab.requests'
                : k === 'reports'
                  ? 'admin.tab.reports'
                  : k === 'moderators'
                    ? 'admin.tab.moderators'
                    : 'admin.tab.feedback',
            )}
          </button>
        ))}
      </div>
      {tab === 'stats' ? (
        <StatsPanel />
      ) : tab === 'requests' ? (
        <PendingRequests />
      ) : tab === 'reports' ? (
        <ReportsPanel />
      ) : tab === 'moderators' ? (
        <ModeratorsList />
      ) : (
        <FeedbackList />
      )}
    </div>
  );
}

function PendingRequests() {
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
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl bg-night-3 p-3 text-sm">
            <dt className="text-muted">{t('admin.declaredName')}</dt>
            <dd className="font-semibold">{item.declaredName ?? '—'}</dd>
            <dt className="text-muted">{t('admin.expectedCode')}</dt>
            <dd className="font-mono font-bold tracking-widest">{item.challengeCode ?? '—'}</dd>
          </dl>
          <p className="text-xs text-muted">{t('admin.checklist')}</p>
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

const ACTION_KEYS = {
  meetup_created: 'admin.action.meetup_created',
  trip_updated: 'admin.action.trip_updated',
  stadium_updated: 'admin.action.stadium_updated',
  content_removed: 'admin.action.content_removed',
  report_dismissed: 'admin.action.report_dismissed',
  member_muted: 'admin.action.member_muted',
  member_unmuted: 'admin.action.member_unmuted',
  moderator_approved: 'admin.action.moderator_approved',
  moderator_revoked: 'admin.action.moderator_revoked',
  meetup_updated: 'admin.action.meetup_updated',
  meetup_deleted: 'admin.action.meetup_deleted',
  alert_posted: 'admin.action.alert_posted',
  alert_removed: 'admin.action.alert_removed',
  guest_removed: 'admin.action.guest_removed',
} as const;

function ModeratorsList() {
  const { t, relativeTime, locale } = useI18n();
  const [items, setItems] = useState<ModeratorSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    api
      .moderators()
      .then(setItems)
      .catch((err) => setError(describeError(err, t)));
  }, [t]);

  async function revoke(m: ModeratorSummary) {
    if (!window.confirm(t('admin.revokeConfirm', { name: m.user.name || m.user.email, club: m.club.name }))) return;
    try {
      await api.revokeModerator(m.user.id, m.club.id);
      setItems((list) => list?.filter((x) => !(x.user.id === m.user.id && x.club.id === m.club.id)) ?? null);
    } catch (err) {
      setError(describeError(err, t));
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {error && <p className="text-sm text-danger">{error}</p>}
      {items === null && !error && <div className="h-24 animate-pulse rounded-2xl bg-night-2" aria-hidden="true" />}
      {items?.length === 0 && <p className="py-6 text-center text-sm text-muted">{t('admin.noModerators')}</p>}
      {items?.map((m) => {
        const key = `${m.user.id}:${m.club.id}`;
        return (
          <article key={key} className="flex flex-col gap-3 rounded-2xl bg-night-2 p-4">
            <header className="flex items-center gap-2">
              <Avatar name={m.user.name} image={m.user.image} size={32} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{m.user.name || '—'}</p>
                <p className="truncate text-xs text-muted">
                  {m.club.name} · {t('admin.until', { date: formatDate(m.verifiedUntil, locale) })}
                </p>
              </div>
            </header>
            <button type="button" onClick={() => setOpen(open === key ? null : key)} className="text-start text-sm text-sky">
              {t('admin.actions30d', { count: String(m.actionCount30d) })}
            </button>
            {open === key && (
              <ul className="flex flex-col gap-1 text-xs">
                {m.recentActions.length === 0 && <li className="text-muted">—</li>}
                {m.recentActions.map((a, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="shrink-0 text-muted">{relativeTime(a.createdAt)}</span>
                    <span className="min-w-0 truncate">
                      {t(ACTION_KEYS[a.action])}
                      {a.details ? ` · ${a.details}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" onClick={() => revoke(m)} className="h-10 rounded-full border border-line text-sm text-danger">
              {t('admin.revoke')}
            </button>
          </article>
        );
      })}
    </div>
  );
}

function FeedbackList() {
  const { t, relativeTime } = useI18n();
  const [items, setItems] = useState<FeedbackItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .feedbackList()
      .then(setItems)
      .catch((err) => setError(describeError(err, t)));
  }, [t]);

  async function toggle(item: FeedbackItem) {
    const handled = !item.handledAt;
    try {
      await api.markFeedback(item.id, handled);
      setItems((list) => list?.map((x) => (x.id === item.id ? { ...x, handledAt: handled ? new Date().toISOString() : null } : x)) ?? null);
    } catch (err) {
      setError(describeError(err, t));
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {error && <p className="text-sm text-danger">{error}</p>}
      {items === null && !error && <div className="h-24 animate-pulse rounded-2xl bg-night-2" aria-hidden="true" />}
      {items?.length === 0 && <p className="py-6 text-center text-sm text-muted">{t('admin.noFeedback')}</p>}
      {items?.map((f) => (
        <article key={f.id} className={`flex flex-col gap-2 rounded-2xl bg-night-2 p-4 ${f.handledAt ? 'opacity-60' : ''}`}>
          <p dir="auto" className="text-sm break-words whitespace-pre-wrap">{f.message}</p>
          <p className="text-xs text-muted">
            {f.user ? `${f.user.name || '—'} · ${f.user.email}` : t('admin.feedbackAnonymous')} · {relativeTime(f.createdAt)}
          </p>
          {f.context && <p className="text-xs break-words text-muted">{f.context}</p>}
          <button type="button" onClick={() => toggle(f)} className="h-9 self-start rounded-full bg-night-3 px-4 text-xs">
            {f.handledAt ? t('admin.feedbackReopen') : t('admin.feedbackDone')}
          </button>
        </article>
      ))}
    </div>
  );
}

function StatsPanel() {
  const { t, locale } = useI18n();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .adminStats()
      .then(setStats)
      .catch((err) => setError(describeError(err, t)));
  }, [t]);

  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!stats) return <div className="h-40 animate-pulse rounded-2xl bg-night-2" aria-hidden="true" />;

  const today = stats.daily[stats.daily.length - 1];
  const sum = (k: 'visitors' | 'signups' | 'pageviews', n: number) => stats.daily.slice(-n).reduce((a, d) => a + d[k], 0);
  const max = Math.max(1, ...stats.daily.map((d) => d.visitors));
  const tiles: [string, number][] = [
    [t('stats.visitorsToday'), today.visitors],
    [t('stats.visitors7'), sum('visitors', 7)],
    [t('stats.users'), stats.totals.users],
    [t('stats.signups7'), sum('signups', 7)],
    [t('stats.active7'), stats.totals.active7],
    [t('stats.active30'), stats.totals.active30],
    [t('stats.clubs'), stats.totals.followedClubs],
    [t('stats.posts'), stats.totals.posts],
    [t('stats.messages'), stats.totals.messages],
    [t('stats.attendances'), stats.totals.attendances],
  ];
  const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString(dateLocale(locale), { day: 'numeric', month: 'short' });

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-2">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-2xl bg-night-2 p-3">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="text-2xl font-bold tabular-nums">{value.toLocaleString(dateLocale(locale))}</dd>
          </div>
        ))}
      </dl>

      <section className="rounded-2xl bg-night-2 p-3">
        <h4 className="mb-1 text-sm font-semibold">{t('stats.chartTitle')}</h4>
        <p className="mb-3 text-xs text-muted">{t('stats.chartHint')}</p>
        <div className="flex h-32 items-end gap-[3px]" role="img" aria-label={t('stats.chartTitle')}>
          {stats.daily.map((d) => (
            <div key={d.day} className="flex h-full flex-1 flex-col justify-end" title={`${dayLabel(d.day)} · ${d.visitors} · ${d.signedInVisitors}`}>
              <div className="w-full rounded-t-sm bg-sky/40" style={{ height: `${((d.visitors - d.signedInVisitors) / max) * 100}%` }} />
              <div className="w-full bg-brand" style={{ height: `${(d.signedInVisitors / max) * 100}%` }} />
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-muted">
          <span>{dayLabel(stats.daily[0].day)}</span>
          <span>{dayLabel(today.day)}</span>
        </div>
        <p className="mt-2 flex gap-4 text-xs text-muted">
          <span>
            <span className="me-1 inline-block size-2 rounded-sm bg-brand" aria-hidden="true" />
            {t('stats.signedIn')}
          </span>
          <span>
            <span className="me-1 inline-block size-2 rounded-sm bg-sky/40" aria-hidden="true" />
            {t('stats.anonymous')}
          </span>
        </p>
      </section>

      <section className="rounded-2xl bg-night-2 p-3">
        <h4 className="mb-1 text-sm font-semibold">{t('stats.sources')}</h4>
        <p className="mb-2 text-xs text-muted">{t('stats.sourcesHint')}</p>
        {stats.sources.length === 0 && <p className="text-sm text-muted">—</p>}
        {stats.sources.length > 0 && (
          <table className="w-full text-sm [&_td]:align-top [&_td]:ps-1 [&_th]:ps-1">
            <thead>
              <tr className="text-xs text-muted">
                <th className="text-start font-normal">{t('stats.source')}</th>
                <th className="text-end font-normal">{t('stats.sourceVisits')}</th>
                <th className="text-end font-normal">{t('stats.sourceMatch')}</th>
                <th className="text-end font-normal">{t('stats.sourceGuests')}</th>
                <th className="text-end font-normal">{t('stats.sourceAccounts')}</th>
                <th className="text-end font-normal">{t('stats.sourceGoing')}</th>
              </tr>
            </thead>
            <tbody>
              {stats.sources.map((s) => (
                <tr key={s.source}>
                  <td className="max-w-0 min-w-16 break-all py-0.5 font-mono text-xs">{s.source}</td>
                  <td className="text-end tabular-nums">{s.arrivals}</td>
                  <td className="text-end tabular-nums">{s.matchViews}</td>
                  <td className="text-end tabular-nums">{s.converted > 0 ? `${s.guests} (${s.converted})` : s.guests}</td>
                  <td className="text-end tabular-nums">{s.accounts}</td>
                  <td className="text-end tabular-nums">{s.going}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="rounded-2xl bg-night-2 p-3">
        <h4 className="mb-2 text-sm font-semibold">{t('stats.topClubs')}</h4>
        {stats.topClubs.length === 0 && <p className="text-sm text-muted">—</p>}
        <ol className="flex flex-col gap-1 text-sm">
          {stats.topClubs.map((c, i) => (
            <li key={c.id} className="flex gap-2">
              <span className="w-5 text-muted tabular-nums">{i + 1}.</span>
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              <span className="tabular-nums">{c.members}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

// ---------- Entre modérateurs du club : 3 confirmations valident un nouveau modérateur, 3 signalements retirent le rôle ----------

function ClubPeers({ clubId }: { clubId: string }) {
  const { t, relativeTime } = useI18n();
  const [requests, setRequests] = useState<PeerRequest[] | null>(null);
  const [mods, setMods] = useState<PeerModerator[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.peerRequests(clubId).then(setRequests).catch((err) => setError(describeError(err, t)));
    api.peerModerators(clubId).then(setMods).catch((err) => setError(describeError(err, t)));
  }, [clubId, t]);

  async function confirm(item: PeerRequest) {
    try {
      const res = await api.confirmPeerRequest(clubId, item.id);
      setRequests((list) =>
        res.status === 'approved'
          ? (list?.filter((x) => x.id !== item.id) ?? null)
          : (list?.map((x) => (x.id === item.id ? { ...x, votes: res.votes, votedByMe: true } : x)) ?? null),
      );
      if (res.status === 'approved') window.alert(t('peers.approved', { name: item.user.name }));
    } catch (err) {
      setError(describeError(err, t));
    }
  }

  async function flag(m: PeerModerator) {
    const reason = window.prompt(t('peers.flagPrompt', { name: m.name }));
    if (reason === null) return;
    try {
      const res = await api.flagModerator(clubId, m.id, reason);
      setMods((list) => (res.revoked ? (list?.filter((x) => x.id !== m.id) ?? null) : (list?.map((x) => (x.id === m.id ? { ...x, flaggedByMe: true } : x)) ?? null)));
      if (res.revoked) window.alert(t('peers.revoked', { name: m.name }));
    } catch (err) {
      setError(describeError(err, t));
    }
  }

  async function unflag(m: PeerModerator) {
    try {
      await api.unflagModerator(clubId, m.id);
      setMods((list) => list?.map((x) => (x.id === m.id ? { ...x, flaggedByMe: false } : x)) ?? null);
    } catch (err) {
      setError(describeError(err, t));
    }
  }

  return (
    <div className="mt-2 flex flex-col gap-4 border-t border-line pt-4">
      {error && <p className="text-sm text-danger">{error}</p>}

      <section className="flex flex-col gap-3">
        <h4 className="font-semibold">{t('peers.requests.title')}</h4>
        <p className="text-xs text-muted">{t('peers.requests.explain')}</p>
        {requests?.length === 0 && <p className="text-sm text-muted">{t('peers.requests.empty')}</p>}
        {requests?.map((item) => (
          <article key={item.id} className="flex flex-col gap-3 rounded-2xl bg-night-3 p-3">
            <header className="flex items-center gap-2">
              <Avatar name={item.user.name} image={item.user.image} size={32} />
              <p className="min-w-0 flex-1 truncate text-sm font-semibold">{item.user.name || '—'}</p>
              <span className="text-xs text-muted">{relativeTime(item.createdAt)}</span>
            </header>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted">{t('admin.declaredName')}</dt>
              <dd className="font-semibold">{item.declaredName ?? '—'}</dd>
              <dt className="text-muted">{t('admin.expectedCode')}</dt>
              <dd className="font-mono font-bold tracking-widest">{item.challengeCode ?? '—'}</dd>
            </dl>
            <p className="text-xs text-muted">{t('admin.checklist')}</p>
            {item.proofUrl ? (
              <a href={item.proofUrl} target="_blank" rel="noreferrer">
                <img src={item.proofUrl} alt={t('admin.proofAlt')} className="max-h-72 w-full rounded-xl bg-night object-contain" />
              </a>
            ) : (
              <p className="text-sm text-danger">{t('admin.noProof')}</p>
            )}
            <button
              type="button"
              disabled={item.votedByMe}
              onClick={() => confirm(item)}
              className="h-11 rounded-full bg-brand text-sm font-semibold disabled:bg-night disabled:text-sky"
            >
              {item.votedByMe ? t('peers.confirmed', { n: item.votes, needed: item.needed }) : t('peers.confirm', { n: item.votes, needed: item.needed })}
            </button>
          </article>
        ))}
      </section>

      <section className="flex flex-col gap-2">
        <h4 className="font-semibold">{t('peers.mods.title')}</h4>
        <p className="text-xs text-muted">{t('peers.mods.explain')}</p>
        {mods?.length === 0 && <p className="text-sm text-muted">{t('peers.mods.empty')}</p>}
        {mods?.map((m) => (
          <div key={m.id} className="flex items-center gap-2">
            <Avatar name={m.name} image={m.image} size={28} />
            <span className="min-w-0 flex-1 truncate text-sm">{m.name}</span>
            {m.flaggedByMe ? (
              <button type="button" onClick={() => unflag(m)} className="h-9 rounded-full border border-line px-3 text-xs text-muted">
                {t('peers.flagged')}
              </button>
            ) : (
              <button type="button" onClick={() => flag(m)} className="h-9 rounded-full border border-line px-3 text-xs">
                {t('peers.flag')}
              </button>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
