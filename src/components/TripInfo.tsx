// Infos du déplacement pour CE match (autorisé ou non, billets, entrée, transport), avec leur source officielle,
// et « Préviens-moi ». Remplies par les modérateurs du club visiteur.
import { useState, type FormEvent } from 'react';
import { api, type AwayStatus, type NextMatch, type StadiumSheet, type Trip, type TripInput } from '../api';
import { dateLocale, useI18n } from '../i18n';
import { describeError } from '../lib/errors';
import { saveFollowIntent } from '../lib/follow';
import { enablePush } from '../lib/push';
import { Field, formatDuration, Row } from './TripTab';

const STATUSES: AwayStatus[] = ['unknown', 'allowed', 'restricted', 'banned'];
const STATUS_LOOK: Record<AwayStatus, { icon: string; className: string }> = {
  unknown: { icon: '❔', className: 'bg-night-3 text-white' },
  allowed: { icon: '✅', className: 'bg-brand/20 text-white' },
  restricted: { icon: '⚠️', className: 'bg-sky/15 text-sky' },
  banned: { icon: '⛔', className: 'bg-danger/15 text-danger' },
};

interface Props {
  match: NextMatch;
  sheet: StadiumSheet;
  signedIn: boolean;
  onRequestLogin: () => void;
  onChange: (change: Partial<StadiumSheet>) => void;
}

export function TripInfo({ match, sheet, signedIn, onRequestLogin, onChange }: Props) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const trip = sheet.trip ?? null;

  if (editing) {
    return (
      <TripForm
        matchId={match.id}
        trip={trip}
        onCancel={() => setEditing(false)}
        onSaved={(saved) => {
          onChange({ trip: saved });
          setEditing(false);
        }}
      />
    );
  }

  return (
    <section aria-labelledby="away-title" className="flex flex-col gap-4 rounded-2xl bg-night-2 p-4">
      <h2 id="away-title" className="text-xl font-bold">
        🧳 {t('away.title')}
      </h2>
      {trip ? <TripDetails trip={trip} kickoffAt={match.kickoffAt} /> : <p className="text-muted">{t('away.none')}</p>}
      <Follow matchId={match.id} following={Boolean(sheet.following)} signedIn={signedIn} onRequestLogin={onRequestLogin} onChange={onChange} />
      {sheet.canEditTrip && (
        <button type="button" onClick={() => setEditing(true)} className="h-11 rounded-full border border-line text-sm font-medium">
          {trip ? t('away.edit') : t('away.create')}
        </button>
      )}
    </section>
  );
}

function TripDetails({ trip, kickoffAt }: { trip: Trip; kickoffAt: string }) {
  const { t, locale, relativeTime } = useI18n();
  const look = STATUS_LOOK[trip.awayStatus];
  // Midi UTC : le même jour dans tous les fuseaux des clubs suivis.
  const expected = trip.expectedOn ? new Date(`${trip.expectedOn}T12:00:00Z`) : null;
  const gatesTime =
    trip.gatesOpenMinutes === null
      ? null
      : new Date(new Date(kickoffAt).getTime() - trip.gatesOpenMinutes * 60_000).toLocaleTimeString(dateLocale(locale), { hour: '2-digit', minute: '2-digit' });

  return (
    <>
      <p className={`rounded-xl px-3 py-2 font-semibold ${look.className}`}>
        <span aria-hidden="true">{look.icon}</span> {t(`away.status.${trip.awayStatus}`)}
      </p>
      {expected && expected.getTime() > Date.now() && (
        <p className="text-sm text-sky">🗓️ {t('away.expected', { date: expected.toLocaleDateString(dateLocale(locale), { day: 'numeric', month: 'long' }) })}</p>
      )}
      {trip.entrance && <Row label={t('trip.awayGate')} value={trip.entrance} strong />}
      {trip.gatesOpenMinutes !== null && gatesTime && (
        <Row label={t('trip.gatesOpen')} value={t('trip.gatesOpenValue', { duration: formatDuration(trip.gatesOpenMinutes), time: gatesTime })} />
      )}
      {trip.ticketCount !== null && <Row label={t('away.tickets')} value={trip.ticketCount.toLocaleString(dateLocale(locale))} />}
      {trip.ticketInfo && <Row label={t('away.ticketInfo')} value={trip.ticketInfo} />}
      {trip.transport && <Row label={t('away.transport')} value={trip.transport} />}
      {trip.notes && <Row label={t('away.notes')} value={trip.notes} />}
      <p className="text-xs text-muted">
        <a href={trip.sourceUrl} target="_blank" rel="noreferrer" className="text-sky underline">
          {t('away.source', { host: new URL(trip.sourceUrl).hostname.replace(/^www\./, '') })}
        </a>
        {' · '}
        {t('trip.updated', { when: relativeTime(trip.updatedAt) })}
      </p>
    </>
  );
}

interface FollowProps {
  matchId: string;
  following: boolean;
  signedIn: boolean;
  onRequestLogin: () => void;
  onChange: (change: Partial<StadiumSheet>) => void;
}

function Follow({ matchId, following, signedIn, onRequestLogin, onChange }: FollowProps) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    if (!signedIn) {
      saveFollowIntent(matchId);
      onRequestLogin();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // La permission se demande dans la foulée du geste ; refusée ou impossible, l'email prend le relais.
      if (!following) await enablePush().catch(() => undefined);
      await api.followTrip(matchId, !following);
      onChange({ following: !following });
    } catch (err) {
      setError(describeError(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1 text-center">
      {following && (
        <p role="status" className="text-sm text-sky">
          {t('away.following')}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={toggle}
        className={following ? 'h-11 text-sm text-muted disabled:opacity-60' : 'h-12 rounded-full bg-brand font-semibold active:bg-brand-strong disabled:opacity-60'}
      >
        {following ? t('away.unfollow') : t('away.follow')}
      </button>
      {!signedIn && <p className="text-xs text-muted">{t('away.login')}</p>}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

// ---------- Édition (modérateurs du club visiteur) ----------

const EMPTY: TripInput = {
  awayStatus: 'unknown',
  ticketCount: null,
  ticketInfo: null,
  entrance: null,
  gatesOpenMinutes: null,
  transport: null,
  notes: null,
  sourceUrl: '',
  expectedOn: null,
};

function TripForm({ matchId, trip, onCancel, onSaved }: { matchId: string; trip: Trip | null; onCancel: () => void; onSaved: (trip: Trip) => void }) {
  const { t } = useI18n();
  const [form, setForm] = useState<TripInput>(() => {
    if (!trip) return EMPTY;
    const { updatedAt: _updatedAt, ...input } = trip;
    return input;
  });
  // Coché pour une nouvelle fiche ; à cocher soi-même ensuite, pour ne pas prévenir à chaque faute corrigée.
  const [notify, setNotify] = useState(!trip);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof TripInput>(key: K, value: TripInput[K]) => setForm((f) => ({ ...f, [key]: value }));
  const number = (value: string) => (value === '' ? null : Number(value));

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      onSaved((await api.saveTrip(matchId, form, notify)).trip);
    } catch (err) {
      setError(describeError(err, t));
      setSaving(false);
    }
  }

  const input = 'h-12 w-full rounded-xl border border-line bg-night px-3 text-base text-white focus:border-sky focus:outline-none';
  const area = 'rounded-xl border border-line bg-night p-3 text-base text-white focus:border-sky focus:outline-none';

  return (
    <form onSubmit={save} className="flex flex-col gap-3 rounded-2xl bg-night-2 p-4">
      <Field id="aw-status" label={t('away.form.status')}>
        <select id="aw-status" value={form.awayStatus} onChange={(e) => set('awayStatus', e.target.value as AwayStatus)} className={input}>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`away.status.${s}`)}
            </option>
          ))}
        </select>
      </Field>
      <Field id="aw-source" label={t('away.form.source')}>
        <input id="aw-source" type="url" required pattern="https://.*" maxLength={500} dir="ltr" value={form.sourceUrl} onChange={(e) => set('sourceUrl', e.target.value)} className={input} />
      </Field>
      <Field id="aw-expected" label={t('away.form.expected')}>
        <input id="aw-expected" type="date" value={form.expectedOn ?? ''} onChange={(e) => set('expectedOn', e.target.value || null)} className={input} />
      </Field>
      <Field id="aw-count" label={t('away.form.ticketCount')}>
        <input id="aw-count" type="number" inputMode="numeric" min={0} max={100000} value={form.ticketCount ?? ''} onChange={(e) => set('ticketCount', number(e.target.value))} className={input} />
      </Field>
      <Field id="aw-tickets" label={t('away.form.ticketInfo')}>
        <textarea id="aw-tickets" rows={3} maxLength={500} value={form.ticketInfo ?? ''} onChange={(e) => set('ticketInfo', e.target.value)} className={area} />
      </Field>
      <Field id="aw-entrance" label={t('trip.form.awayGate')}>
        <input id="aw-entrance" maxLength={120} value={form.entrance ?? ''} onChange={(e) => set('entrance', e.target.value)} className={input} />
      </Field>
      <Field id="aw-gates" label={t('trip.form.gatesOpen')}>
        <input id="aw-gates" type="number" inputMode="numeric" min={0} max={360} step={5} value={form.gatesOpenMinutes ?? ''} onChange={(e) => set('gatesOpenMinutes', number(e.target.value))} className={input} />
      </Field>
      <Field id="aw-transport" label={t('away.form.transport')}>
        <textarea id="aw-transport" rows={3} maxLength={1000} value={form.transport ?? ''} onChange={(e) => set('transport', e.target.value)} className={area} />
      </Field>
      <Field id="aw-notes" label={t('away.form.notes')}>
        <textarea id="aw-notes" rows={4} maxLength={1000} value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} className={area} />
      </Field>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="size-5 accent-brand" />
        {t('away.form.notify')}
      </label>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex gap-2">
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
