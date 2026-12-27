// Onglet « Déplacement » : fiche pratique du stade et téléchargement pour le hors-ligne.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, type NextMatch, type Stadium, type StadiumInput, type StadiumSheet } from '../api';
import { useI18n, dateLocale } from '../i18n';
import { describeError } from '../lib/errors';
import { keepOffline, offlineSavedAt, offlineSupported } from '../lib/offline';
import { MatchCard } from './MatchCard';
import { ShareButton } from './ShareButton';
import { TripInfo } from './TripInfo';
import { TripChecklist } from './TripChecklist';
import { matchShareUrl } from '../lib/deepLink';

interface Props {
  clubId: string;
  next: NextMatch | null | undefined;
  signedIn: boolean;
  // Change à la connexion : droits et « Préviens-moi » relus.
  refreshKey: string;
  onRequestLogin: () => void;
}

export function TripTab({ clubId, next, signedIn, refreshKey, onRequestLogin }: Props) {
  const { t } = useI18n();
  const [sheet, setSheet] = useState<StadiumSheet | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!next) return;
    setSheet(null);
    api
      .stadium(next.id)
      .then(setSheet)
      .catch(() => setSheet({ stadium: null, canEdit: false }));
  }, [next, refreshKey]);

  if (next === undefined) return <div className="h-48 animate-pulse rounded-2xl bg-night-2" aria-hidden="true" />;
  if (next === null) return <p className="py-10 text-center text-muted">{t('match.none')}</p>;

  const isHome = next.home.id === clubId;
  const stadium = sheet?.stadium ?? null;
  const place = stadium?.city ?? stadium?.name ?? next.stadium?.city ?? next.stadium?.name ?? null;
  const title = isHome ? t('trip.home') : place ? t('trip.away', { place }) : t('trip.awayNoPlace');

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">{title}</h1>
      <MatchCard match={next} />
      <ShareButton
        url={matchShareUrl(next.id, clubId)}
        title={title}
        text={t('share.tripText', { match: `${next.home.name} – ${next.away.name}` })}
        label={t('share.trip')}
      />

      {!isHome && sheet && (
        <TripInfo
          key={`info-${next.id}`}
          match={next}
          sheet={sheet}
          signedIn={signedIn}
          onRequestLogin={onRequestLogin}
          onChange={(change) => setSheet((s) => (s ? { ...s, ...change } : s))}
        />
      )}

      <TripChecklist
        key={next.id}
        matchId={next.id}
        kickoffAt={next.kickoffAt}
        away={!isHome}
        hasBannedItems={Boolean(stadium?.bannedItems)}
      />

      {sheet === null && <div className="h-40 animate-pulse rounded-2xl bg-night-2" aria-hidden="true" />}

      {sheet && editing && (
        <StadiumForm
          matchId={next.id}
          stadium={stadium}
          onCancel={() => setEditing(false)}
          onSaved={(saved) => {
            setSheet((s) => ({ ...s, ...saved }));
            setEditing(false);
          }}
        />
      )}

      {sheet && !editing && stadium && <StadiumCard stadium={isHome ? stadium : generalStadium(stadium, sheet.trip)} kickoffAt={next.kickoffAt} />}

      {sheet && !editing && !stadium && (
        <div className="rounded-2xl border border-dashed border-line p-5 text-center">
          <p className="font-medium">{t('trip.noSheet')}</p>
          {!sheet.canEdit && <p className="mt-1 text-sm text-muted">{t('trip.noSheetHint')}</p>}
        </div>
      )}

      {sheet?.canEdit && !editing && (
        <button type="button" onClick={() => setEditing(true)} className="h-11 rounded-full border border-line text-sm font-medium">
          {stadium ? t('trip.edit') : t('trip.create')}
        </button>
      )}

      <OfflineButton matchId={next.id} clubId={clubId} />
    </div>
  );
}

// ---------- Fiche ----------

// L'entrée et l'horaire donnés pour ce match remplacent ceux, habituels, de la fiche du stade.
function generalStadium(stadium: Stadium, trip: StadiumSheet['trip']): Stadium {
  return {
    ...stadium,
    awayGate: trip?.entrance ? null : stadium.awayGate,
    gatesOpenMinutes: trip?.gatesOpenMinutes != null ? null : stadium.gatesOpenMinutes,
  };
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${String(m).padStart(2, '0')}`;
}

function StadiumCard({ stadium, kickoffAt }: { stadium: Stadium; kickoffAt: string }) {
  const { t, locale, relativeTime } = useI18n();
  const query = stadium.lat !== null && stadium.lng !== null ? `${stadium.lat},${stadium.lng}` : [stadium.name, stadium.address, stadium.city].filter(Boolean).join(', ');
  const banned = (stadium.bannedItems ?? '')
    .split(/\n|,/)
    .map((x) => x.trim())
    .filter(Boolean);
  const gatesTime =
    stadium.gatesOpenMinutes !== null
      ? new Date(new Date(kickoffAt).getTime() - stadium.gatesOpenMinutes * 60_000).toLocaleTimeString(dateLocale(locale), {
          hour: '2-digit',
          minute: '2-digit',
        })
      : null;

  return (
    <article className="flex flex-col gap-4 rounded-2xl bg-night-2 p-4">
      <header>
        <h2 className="text-xl font-bold">{stadium.name}</h2>
        {(stadium.address || stadium.city) && (
          <p className="mt-1 text-sm text-muted">{[stadium.address, stadium.city].filter(Boolean).join(', ')}</p>
        )}
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex h-11 items-center gap-2 rounded-full bg-brand px-4 text-sm font-semibold"
        >
          📍 {t('trip.directions')}
        </a>
      </header>

      {stadium.awayGate && <Row label={t('trip.awayGate')} value={stadium.awayGate} strong />}
      {stadium.gatesOpenMinutes !== null && gatesTime && (
        <Row label={t('trip.gatesOpen')} value={t('trip.gatesOpenValue', { duration: formatDuration(stadium.gatesOpenMinutes), time: gatesTime })} />
      )}
      {banned.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{t('trip.bannedItems')}</h3>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {banned.map((item) => (
              <li key={item} dir="auto" className="rounded-full bg-danger/15 px-3 py-1 text-sm text-danger">
                🚫 {item}
              </li>
            ))}
          </ul>
        </div>
      )}
      {stadium.notes && <Row label={t('trip.notes')} value={stadium.notes} />}
      {stadium.updatedAt && <p className="text-xs text-muted">{t('trip.updated', { when: relativeTime(stadium.updatedAt) })}</p>}
    </article>
  );
}

export function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</h3>
      <p className={`mt-0.5 break-words ${strong ? 'text-lg font-semibold' : 'text-base'}`}>
        {/* Chaque ligne prend son propre sens de lecture : une fiche peut mêler arabe et français. */}
        {value.split('\n').map((line, i) => (
          <span key={i} dir="auto" className="block min-h-[1lh] whitespace-pre-wrap">
            {line}
          </span>
        ))}
      </p>
    </div>
  );
}

// ---------- Édition (modérateurs) ----------

interface FormProps {
  matchId: string;
  stadium: Stadium | null;
  onCancel: () => void;
  onSaved: (sheet: StadiumSheet) => void;
}

function StadiumForm({ matchId, stadium, onCancel, onSaved }: FormProps) {
  const { t } = useI18n();
  const [form, setForm] = useState<StadiumInput>({
    name: stadium?.name ?? '',
    city: stadium?.city ?? '',
    address: stadium?.address ?? '',
    awayGate: stadium?.awayGate ?? '',
    gatesOpenMinutes: stadium?.gatesOpenMinutes ?? null,
    bannedItems: stadium?.bannedItems ?? '',
    notes: stadium?.notes ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof StadiumInput>(key: K, value: StadiumInput[K]) => setForm((f) => ({ ...f, [key]: value }));

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      onSaved(await api.saveStadium(matchId, form));
    } catch (err) {
      setError(describeError(err, t));
      setSaving(false);
    }
  }

  const input = 'h-12 rounded-xl border border-line bg-night px-3 text-base text-white placeholder:text-muted focus:border-sky focus:outline-none';
  const area = 'rounded-xl border border-line bg-night p-3 text-base text-white placeholder:text-muted focus:border-sky focus:outline-none';

  return (
    <form onSubmit={save} className="flex flex-col gap-2 rounded-2xl bg-night-2 p-4">
      <Field id="st-name" label={t('trip.form.name')}>
        <input id="st-name" required maxLength={120} value={form.name} onChange={(e) => set('name', e.target.value)} className={input} />
      </Field>
      <Field id="st-city" label={t('trip.form.city')}>
        <input id="st-city" maxLength={80} value={form.city} onChange={(e) => set('city', e.target.value)} className={input} />
      </Field>
      <Field id="st-address" label={t('trip.form.address')}>
        <input id="st-address" maxLength={200} value={form.address} onChange={(e) => set('address', e.target.value)} className={input} />
      </Field>
      <Field id="st-gate" label={t('trip.form.awayGate')}>
        <input id="st-gate" maxLength={120} value={form.awayGate} onChange={(e) => set('awayGate', e.target.value)} className={input} />
      </Field>
      <Field id="st-open" label={t('trip.form.gatesOpen')}>
        <input
          id="st-open"
          type="number"
          inputMode="numeric"
          min={0}
          max={360}
          step={15}
          value={form.gatesOpenMinutes ?? ''}
          onChange={(e) => set('gatesOpenMinutes', e.target.value === '' ? null : Number(e.target.value))}
          className={input}
        />
      </Field>
      <Field id="st-banned" label={t('trip.form.bannedItems')}>
        <textarea id="st-banned" rows={3} maxLength={500} value={form.bannedItems} onChange={(e) => set('bannedItems', e.target.value)} className={area} />
      </Field>
      <Field id="st-notes" label={t('trip.form.notes')}>
        <textarea id="st-notes" rows={4} maxLength={1000} value={form.notes} onChange={(e) => set('notes', e.target.value)} className={area} />
      </Field>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="mt-1 flex gap-2">
        <button type="button" onClick={onCancel} className="h-11 flex-1 rounded-full border border-line text-sm">
          {t('common.close')}
        </button>
        <button type="submit" disabled={saving} className="h-11 flex-1 rounded-full bg-brand text-sm font-semibold disabled:opacity-60">
          {t('trip.form.save')}
        </button>
      </div>
    </form>
  );
}

export function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}

// ---------- Hors-ligne ----------

function OfflineButton({ matchId, clubId }: { matchId: string; clubId: string }) {
  const { t, relativeTime } = useI18n();
  const [savedAt, setSavedAt] = useState(() => offlineSavedAt(matchId));
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle');

  if (!offlineSupported()) {
    return <p className="text-center text-xs text-muted">{t('trip.offline.unsupported')}</p>;
  }

  async function keep() {
    setState('saving');
    const ok = await keepOffline(matchId, clubId);
    setState(ok ? 'idle' : 'failed');
    if (ok) setSavedAt(offlineSavedAt(matchId));
  }

  return (
    <div className="flex flex-col items-center gap-1">
      <button
        type="button"
        onClick={keep}
        disabled={state === 'saving'}
        className="h-12 w-full rounded-full border border-line font-semibold disabled:opacity-60"
      >
        ⬇️ {state === 'saving' ? t('trip.offline.saving') : t('trip.offline.keep')}
      </button>
      {savedAt && state !== 'saving' && <p className="text-xs text-sky">{t('trip.offline.saved', { when: relativeTime(savedAt) })}</p>}
      {state === 'failed' && <p className="text-xs text-danger">{t('trip.offline.failed')}</p>}
    </div>
  );
}
