// Onglet « Match » : présence, point de rendez-vous, présents et salon en direct.
// Réservé aux membres du club ; les autres voient le match et le nombre de présents.
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError, type MatchAlert, type Attendee, type AttendanceStatus, type Guest, type Presence, type ChatMessage, type MatchRoom as Room, type Meetup, type NextMatch } from '../api';
import { useI18n, dateLocale } from '../i18n';
import { describeError } from '../lib/errors';
import { getSocket } from '../lib/socket';
import { forgetGuestToken } from '../lib/guest';
import { keepOffline, offlineSavedAt, offlineSupported } from '../lib/offline';
import { Avatar } from './Avatar';
import { MatchCard } from './MatchCard';
import { ReportButton } from './ReportButton';
import { StoryShare } from './StoryShare';
import { MatchDay } from './MatchDay';
import { ModeratorCall } from './ModeratorCall';
import { NotifyCard } from './NotifyCard';
import { GuestGoing } from './GuestGoing';
import { GoingCount } from './GoingCount';

const MESSAGE_MAX = 300;

interface Props {
  clubId: string;
  clubName: string;
  next: NextMatch | null | undefined;
  refreshKey: string;
  onRequestLogin: () => void;
  callModerator: string | null;
  onBecomeModerator: () => void;
  // Le nombre a changé (réponse, temps réel) : les autres onglets restent à jour.
  onGoingCount?: (count: number) => void;
}

export function MatchRoom({ clubId, clubName, next, refreshKey, onRequestLogin, callModerator, onBecomeModerator, onGoingCount }: Props) {
  const { t } = useI18n();
  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState<string | null>(null);

  const matchId = next?.id ?? null;

  const load = useCallback(() => {
    if (!matchId) return;
    api
      .room(matchId, clubId)
      .then((r) => {
        setRoom(r);
        setError(null);
      })
      .catch(() => setError(t('common.error')));
  }, [matchId, clubId, t]);

  useEffect(() => {
    setRoom(null);
    load();
  }, [load, refreshKey]);

  const roomCount = room?.goingCount;
  useEffect(() => {
    if (roomCount !== undefined) onGoingCount?.(roomCount);
  }, [roomCount, onGoingCount]);

  if (next === undefined) return <div className="h-48 animate-pulse rounded-2xl bg-night-2" aria-hidden="true" />;
  if (next === null) return <p className="py-10 text-center text-muted">{t('match.none')}</p>;


  // Toujours après « J'y vais » : un nouveau venu dit d'abord qu'il vient.
  const call = callModerator && room && room.meetups.length === 0 ? <ModeratorCall clubName={callModerator} onBecome={onBecomeModerator} /> : null;

  return (
    <div className="flex flex-col gap-5">
      <MatchCard match={next} />
      <MatchDay away={next.away.id === clubId} match={next} meetups={room?.meetups ?? []} />
      {room && matchId && (room.alerts.length > 0 || room.viewer.isModerator) && (
        <Alerts
          alerts={room.alerts}
          isModerator={room.viewer.isModerator}
          matchId={matchId}
          clubId={clubId}
          onChange={(alerts) => setRoom((r) => (r ? { ...r, alerts } : r))}
        />
      )}
      {/* Juste au-dessus de « J'y vais » (invité ou membre). Avant le chargement du salon : le nombre du prochain match. */}
      <GoingCount count={room?.goingCount ?? next.goingCount} youAreGoing={Boolean(room && (room.viewer.attendance || room.viewer.guest))} />
      {error && <p className="text-center text-sm text-danger">{error}</p>}

      {room && !room.viewer.signedIn && matchId && (
        <GuestGoing
          key={`${matchId}:${clubId}`}
          room={room}
          matchId={matchId}
          clubId={clubId}
          onChange={({ goingCount, guest }) => setRoom((r) => (r ? { ...r, goingCount, viewer: { ...r.viewer, guest } } : r))}
        />
      )}

      {room && !room.viewer.isMember && (
        <div className="rounded-2xl border border-line p-5 text-center">
          <p className="text-sm text-muted">{room.viewer.guest ? t('guest.account') : t('room.membersOnly', { club: clubName })}</p>
          {!room.viewer.signedIn && (
            <button type="button" onClick={onRequestLogin} className="mt-3 h-11 rounded-full bg-brand px-5 font-semibold">
              {room.viewer.guest ? t('guest.accountCta') : t('room.signin')}
            </button>
          )}
        </div>
      )}
      {room && !room.viewer.isMember && call}

      {room && room.viewer.isMember && matchId && (
        <MemberRoom key={`${matchId}:${clubId}`} room={room} matchId={matchId} clubId={clubId} setRoom={setRoom} match={next} clubName={clubName} call={call} />
      )}
    </div>
  );
}

// ---------- Infos de dernière minute (épinglées par les modérateurs, visibles de tous) ----------

const ALERT_MAX = 200;

function Alerts({ alerts, isModerator, matchId, clubId, onChange }: { alerts: MatchAlert[]; isModerator: boolean; matchId: string; clubId: string; onChange: (alerts: MatchAlert[]) => void }) {
  const { t, relativeTime } = useI18n();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function post(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await api.postAlert(matchId, clubId, text.trim()));
      setText('');
      setOpen(false);
    } catch (err) {
      setError(describeError(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function remove(a: MatchAlert) {
    if (!window.confirm(t('alerts.removeConfirm'))) return;
    try {
      onChange(await api.deleteAlert(matchId, clubId, a.id));
    } catch (err) {
      window.alert(describeError(err, t));
    }
  }

  return (
    <section aria-label={t('alerts.title')} className="flex flex-col gap-2">
      {alerts.map((a) => (
        <div key={a.id} role="alert" className="rounded-2xl border border-amber-400/60 bg-amber-400/15 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-300">📢 {t('alerts.title')} · {relativeTime(a.createdAt)}</p>
          <p dir="auto" className="mt-1 whitespace-pre-line font-semibold">{a.body}</p>
          {isModerator && (
            <button type="button" onClick={() => remove(a)} className="mt-2 h-9 text-sm text-muted underline">
              {t('alerts.remove')}
            </button>
          )}
        </div>
      ))}
      {isModerator && !open && alerts.length < 3 && (
        <button type="button" onClick={() => setOpen(true)} className="h-11 rounded-full border border-line text-sm font-medium">
          📢 {t('alerts.add')}
        </button>
      )}
      {isModerator && open && (
        <form onSubmit={post} className="flex flex-col gap-2 rounded-2xl bg-night-2 p-4">
          <label htmlFor="alert-body" className="text-sm text-muted">
            {t('alerts.hint')}
          </label>
          <textarea
            id="alert-body"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={ALERT_MAX}
            rows={3}
            placeholder={t('alerts.placeholder')}
            className="rounded-xl bg-night p-3"
          />
          {error && <p className="text-sm text-danger">{error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => setOpen(false)} className="h-11 flex-1 rounded-full border border-line text-sm">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={busy || !text.trim()} className="h-11 flex-1 rounded-full bg-brand text-sm font-semibold disabled:opacity-60">
              {t('alerts.publish')}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

// ---------- Partie réservée aux membres ----------

interface MemberRoomProps {
  room: Room;
  matchId: string;
  clubId: string;
  setRoom: (update: (room: Room | null) => Room | null) => void;
}

function MemberRoom({ room, matchId, clubId, setRoom, match, clubName, call }: MemberRoomProps & { match: NextMatch; clubName: string; call: ReactNode }) {
  const [connected, setConnected] = useState(true);

  // Tu y vas et le match est dans moins de 36 h : on garde tout pour le hors-ligne
  // (au plus une fois toutes les 6 h), sans attendre que tu y penses.
  useEffect(() => {
    if (!room.viewer.attendance || !offlineSupported()) return;
    const untilKickoff = new Date(room.match.kickoffAt).getTime() - Date.now();
    if (untilKickoff > 36 * 3_600_000 || untilKickoff < -3 * 3_600_000) return;
    const saved = offlineSavedAt(matchId);
    if (saved && Date.now() - new Date(saved).getTime() < 6 * 3_600_000) return;
    void keepOffline(matchId, clubId);
  }, [room.viewer.attendance, room.match.kickoffAt, matchId, clubId]);

  // Temps réel : rejoindre le salon, écouter messages, présences et rendez-vous.
  useEffect(() => {
    const socket = getSocket();
    const join = () => socket.emit('room:join', { matchId, clubId }, (r: { ok: boolean }) => setConnected(r.ok));

    const onMessage = (m: ChatMessage) =>
      setRoom((r) => (r && !r.messages.some((x) => x.id === m.id) ? { ...r, messages: [...r.messages, m] } : r));
    const onPresence = (state: Presence) => setRoom((r) => (r ? { ...r, ...state } : r));
    const onMeetups = () => {
      api
        .meetups(matchId, clubId)
        .then((meetups) => setRoom((r) => (r ? { ...r, meetups } : r)))
        .catch(() => undefined);
    };
    const onAlerts = () => {
      api
        .room(matchId, clubId)
        .then((fresh) => setRoom((r) => (r ? { ...r, alerts: fresh.alerts } : r)))
        .catch(() => undefined);
    };
    const onDelete = ({ id }: { id: string }) =>
      setRoom((r) => (r ? { ...r, messages: r.messages.filter((x) => x.id !== id) } : r));
    const onDisconnect = () => setConnected(false);

    socket.on('connect', join);
    socket.on('disconnect', onDisconnect);
    socket.on('message:new', onMessage);
    socket.on('message:delete', onDelete);
    socket.on('presence:update', onPresence);
    socket.on('meetup:update', onMeetups);
    socket.on('alerts:update', onAlerts);
    if (socket.connected) join();
    else socket.connect();

    return () => {
      socket.emit('room:leave');
      socket.off('connect', join);
      socket.off('disconnect', onDisconnect);
      socket.off('message:new', onMessage);
      socket.off('message:delete', onDelete);
      socket.off('presence:update', onPresence);
      socket.off('meetup:update', onMeetups);
      socket.off('alerts:update', onAlerts);
    };
  }, [matchId, clubId, setRoom]);

  return (
    <>
      <AttendanceButtons room={room} matchId={matchId} clubId={clubId} setRoom={setRoom} />
      {room.viewer.attendance !== null && <StoryShare match={match} clubId={clubId} clubName={clubName} />}
      <NotifyCard />
      {call}
      <Meetups room={room} matchId={matchId} clubId={clubId} setRoom={setRoom} />
      <Attendees
        attendees={room.attendees}
        guests={room.guests ?? []}
        onRemoveGuest={
          room.viewer.isModerator
            ? (id) => api.removeGuest(matchId, clubId, id).then((state) => setRoom((r) => (r ? { ...r, ...state } : r)))
            : null
        }
      />
      <Chat messages={room.messages} viewerId={room.viewer.userId} isModerator={room.viewer.isModerator} matchId={matchId} clubId={clubId} connected={connected} setRoom={setRoom} />
    </>
  );
}

function AttendanceButtons({ room, matchId, clubId, setRoom }: MemberRoomProps) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const current = room.viewer.attendance;

  async function set(status: AttendanceStatus | null) {
    setBusy(true);
    try {
      const state = await api.setAttendance(matchId, clubId, status);
      // L'éventuelle présence « invité » de cet appareil vient d'être remplacée par le compte.
      if (status) forgetGuestToken(matchId);
      setRoom((r) => (r ? { ...r, ...state, viewer: { ...r.viewer, attendance: status } } : r));
    } catch (err) {
      window.alert(describeError(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={busy}
        aria-pressed={current !== null}
        onClick={() => set(current === null ? 'going' : null)}
        className={`h-14 w-full rounded-full text-lg font-bold disabled:opacity-60 ${
          current === null ? 'bg-brand active:bg-brand-strong' : 'border border-brand bg-brand/15 text-sky'
        }`}
      >
        {current === null ? t('match.going') : current === 'going' ? t('match.goingActive') : t('match.atStadiumActive')}
      </button>
      {room.match.isMatchDay && current !== 'at_stadium' && (
        <button
          type="button"
          disabled={busy}
          onClick={() => set('at_stadium')}
          className="h-12 w-full rounded-full border border-line font-semibold disabled:opacity-60"
        >
          🏟️ {t('match.atStadium')}
        </button>
      )}
      {current !== null && (
        <button type="button" disabled={busy} onClick={() => set(null)} className="h-10 text-sm text-muted">
          {t('match.cancel')}
        </button>
      )}
    </div>
  );
}

// ---------- Point de rendez-vous ----------

function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function Meetups({ room, matchId, clubId, setRoom }: MemberRoomProps) {
  const { t, locale } = useI18n();
  const [formOpen, setFormOpen] = useState(false);
  // Rendez-vous en cours de modification (null : le formulaire en crée un nouveau).
  const [editing, setEditing] = useState<Meetup | null>(null);
  const [place, setPlace] = useState('');
  const kickoff = new Date(room.match.kickoffAt);
  const [when, setWhen] = useState(() => toLocalInput(new Date(kickoff.getTime() - 2 * 3_600_000)));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const timeFmt = (d: string) =>
    new Date(d).toLocaleString(dateLocale(locale), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  async function vote(m: Meetup) {
    const on = !m.votedByMe;
    setRoom((r) =>
      r ? { ...r, meetups: r.meetups.map((x) => (x.id === m.id ? { ...x, votedByMe: on, votes: x.votes + (on ? 1 : -1) } : x)) } : r,
    );
    try {
      const meetups = await api.voteMeetup(matchId, clubId, m.id, on);
      setRoom((r) => (r ? { ...r, meetups } : r));
    } catch {
      setRoom((r) => (r ? { ...r, meetups: r.meetups.map((x) => (x.id === m.id ? m : x)) } : r));
    }
  }

  function openNew() {
    setEditing(null);
    setPlace('');
    setWhen(toLocalInput(new Date(kickoff.getTime() - 2 * 3_600_000)));
    setError(null);
    setFormOpen(true);
  }

  function openEdit(m: Meetup) {
    setEditing(m);
    setPlace(m.placeName);
    setWhen(toLocalInput(new Date(m.meetAt)));
    setError(null);
    setFormOpen(true);
  }

  async function remove(m: Meetup) {
    if (!window.confirm(t('meetup.deleteConfirm'))) return;
    try {
      const meetups = await api.deleteMeetup(matchId, clubId, m.id);
      setRoom((r) => (r ? { ...r, meetups } : r));
    } catch (err) {
      window.alert(describeError(err, t));
    }
  }

  async function propose(e: FormEvent) {
    e.preventDefault();
    if (!place.trim() || !when) return;
    setSending(true);
    setError(null);
    try {
      const at = new Date(when).toISOString();
      const meetups = editing
        ? await api.updateMeetup(matchId, clubId, editing.id, place.trim(), at)
        : await api.createMeetup(matchId, clubId, place.trim(), at);
      setRoom((r) => (r ? { ...r, meetups } : r));
      setPlace('');
      setEditing(null);
      setFormOpen(false);
    } catch (err) {
      setError(describeError(err, t));
    } finally {
      setSending(false);
    }
  }

  const votesText = (n: number) => (n === 0 ? t('meetup.votes.zero') : n === 1 ? t('meetup.votes.one') : t('meetup.votes.many', { n }));

  return (
    <section aria-labelledby="meetups-title" className="flex flex-col gap-2">
      <h2 id="meetups-title" className="text-sm font-semibold tracking-wide text-muted uppercase">
        {t('meetup.title')}
      </h2>

      {room.meetups.length === 0 && (
        <p className="rounded-2xl bg-night-2 p-4 text-sm text-muted">
          {room.viewer.isModerator ? t('meetup.noneModerator') : t('meetup.none')}
        </p>
      )}

      {room.meetups.map((m) => (
        <article key={m.id} className="rounded-2xl border border-brand/40 bg-brand/10 p-4">
          <p dir="auto" className="text-lg font-bold break-words">📍 {m.placeName}</p>
          <p className="mt-1 text-base first-letter:uppercase">{timeFmt(m.meetAt)}</p>
          <p className="mt-1 text-xs text-muted">{t('meetup.by', { name: m.createdBy.name || '—' })}</p>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => vote(m)}
              aria-pressed={m.votedByMe}
              className={`h-10 rounded-full px-4 text-sm font-semibold ${m.votedByMe ? 'bg-brand' : 'border border-line'}`}
            >
              {m.votedByMe ? '✓ ' : ''}
              {t('meetup.ok')}
            </button>
            <span className="text-sm text-muted">{votesText(m.votes)}</span>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                m.lat !== null && m.lng !== null ? `${m.lat},${m.lng}` : m.placeName,
              )}`}
              target="_blank"
              rel="noreferrer"
              className="ms-auto text-sm text-sky"
            >
              {t('meetup.directions')}
            </a>
          </div>
          {room.viewer.isModerator && (
            <div className="mt-3 flex gap-2 border-t border-brand/30 pt-3">
              <button type="button" onClick={() => openEdit(m)} className="h-10 flex-1 rounded-full border border-line text-sm">
                ✏️ {t('meetup.edit')}
              </button>
              <button type="button" onClick={() => remove(m)} className="h-10 flex-1 rounded-full border border-line text-sm text-danger">
                {t('meetup.delete')}
              </button>
            </div>
          )}
        </article>
      ))}

      {room.viewer.isModerator && !formOpen && (
        <button type="button" onClick={openNew} className="h-11 rounded-full border border-line text-sm font-medium">
          + {t('meetup.propose')}
        </button>
      )}

      {room.viewer.isModerator && formOpen && (
        <form onSubmit={propose} className="flex flex-col gap-2 rounded-2xl bg-night-2 p-4">
          {editing && (
            <>
              <p className="font-semibold">{t('meetup.editTitle')}</p>
              <p className="text-xs text-muted">{t('meetup.editHint')}</p>
            </>
          )}
          <label htmlFor="meetup-place" className="text-sm font-medium">
            {t('meetup.place')}
          </label>
          <input
            id="meetup-place"
            maxLength={120}
            required
            value={place}
            onChange={(e) => setPlace(e.target.value)}
            placeholder={t('meetup.placePlaceholder')}
            className="h-12 rounded-xl border border-line bg-night px-3 text-base text-white placeholder:text-muted focus:border-sky focus:outline-none"
          />
          <label htmlFor="meetup-time" className="text-sm font-medium">
            {t('meetup.time')}
          </label>
          <input
            id="meetup-time"
            type="datetime-local"
            required
            value={when}
            max={toLocalInput(kickoff)}
            onChange={(e) => setWhen(e.target.value)}
            className="h-12 rounded-xl border border-line bg-night px-3 text-base text-white [color-scheme:dark] focus:border-sky focus:outline-none"
          />
          {error && <p className="text-sm text-danger">{error}</p>}
          <div className="mt-1 flex gap-2">
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setEditing(null);
              }}
              className="h-11 flex-1 rounded-full border border-line text-sm"
            >
              {t('common.close')}
            </button>
            <button type="submit" disabled={sending} className="h-11 flex-1 rounded-full bg-brand text-sm font-semibold disabled:opacity-60">
              {editing ? t('meetup.save') : t('meetup.submit')}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

// ---------- Présents ----------

function Attendees({ attendees, guests, onRemoveGuest }: { attendees: Attendee[]; guests: Guest[]; onRemoveGuest: ((id: string) => Promise<void>) | null }) {
  const { t } = useI18n();

  async function remove(g: Guest) {
    if (!onRemoveGuest || !window.confirm(t('guest.removeConfirm', { name: g.firstName }))) return;
    try {
      await onRemoveGuest(g.id);
    } catch (err) {
      window.alert(describeError(err, t));
    }
  }

  return (
    <section aria-labelledby="attendees-title">
      <h2 id="attendees-title" className="mb-2 text-sm font-semibold tracking-wide text-muted uppercase">
        {t('attendees.title')} ({attendees.length + guests.length})
      </h2>
      {attendees.length + guests.length === 0 ? (
        <p className="text-sm text-muted">{t('attendees.none')}</p>
      ) : (
        <ul className="flex gap-3 overflow-x-auto pb-1">
          {attendees.map((a) => (
            <li key={a.user.id} className="flex w-16 shrink-0 flex-col items-center gap-1 text-center">
              <span className="relative">
                <Avatar name={a.user.name} image={a.user.image} size={44} />
                {a.status === 'at_stadium' && (
                  <span className="absolute -end-1 -bottom-1 text-base" title={t('attendees.atStadium')} aria-label={t('attendees.atStadium')}>
                    🏟️
                  </span>
                )}
              </span>
              <span className="w-full truncate text-xs">{a.user.name || '—'}</span>
            </li>
          ))}
          {guests.map((g) => (
            <li key={g.id} className="flex w-16 shrink-0 flex-col items-center gap-1 text-center">
              <Avatar name={g.firstName} image={null} size={44} />
              <span dir="auto" className="w-full truncate text-xs">{g.firstName}</span>
              <span className="text-xs text-muted">{t('guest.tag')}</span>
              {onRemoveGuest && (
                <button type="button" onClick={() => remove(g)} aria-label={t('guest.remove', { name: g.firstName })} className="h-9 text-xs text-danger underline">
                  {t('guest.removeShort')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------- Salon ----------

interface ChatProps {
  messages: ChatMessage[];
  viewerId: string | null;
  isModerator: boolean;
  matchId: string;
  clubId: string;
  connected: boolean;
  setRoom: (update: (room: Room | null) => Room | null) => void;
}

interface Pending {
  clientId: string;
  body: string;
  createdAt: string;
}

function newClientId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
}

function Chat({ messages, viewerId, isModerator, matchId, clubId, connected, setRoom }: ChatProps) {
  const { t, locale } = useI18n();
  const storageKey = `ft.pending.${matchId}.${clubId}`;
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Messages écrits sans réseau : gardés sur l'appareil et renvoyés au retour du réseau.
  const [pending, setPending] = useState<Pending[]>(() => {
    try {
      return JSON.parse(window.localStorage.getItem(storageKey) ?? '[]') as Pending[];
    } catch {
      return [];
    }
  });
  const list = useRef<HTMLOListElement>(null);
  const flushing = useRef(false);
  const pendingRef = useRef(pending);

  useEffect(() => {
    pendingRef.current = pending;
    try {
      if (pending.length) window.localStorage.setItem(storageKey, JSON.stringify(pending));
      else window.localStorage.removeItem(storageKey);
    } catch {
      // stockage indisponible : la file reste en mémoire
    }
  }, [pending, storageKey]);

  // Reste collé en bas quand un message arrive.
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages.length, pending.length]);

  const deliver = useCallback(
    async (item: Pending): Promise<'sent' | 'retry' | 'dropped'> => {
      try {
        const created = await api.sendMessage(matchId, clubId, item.body, item.clientId);
        setRoom((r) => (r && !r.messages.some((m) => m.id === created.id) ? { ...r, messages: [...r.messages, created] } : r));
        return 'sent';
      } catch (err) {
        if (!(err instanceof ApiError)) return 'retry'; // pas de réponse : réseau coupé
        if (err.status === 409) return 'sent'; // déjà reçu par le serveur
        if (err.status === 429 || err.status >= 500) return 'retry';
        setError(err.message);
        return 'dropped';
      }
    },
    [matchId, clubId, setRoom],
  );

  // Renvoie la file, dans l'ordre, en s'arrêtant au premier échec réseau.
  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      for (const item of [...pendingRef.current]) {
        const result = await deliver(item);
        if (result === 'retry') break;
        setPending((p) => p.filter((x) => x.clientId !== item.clientId));
      }
    } finally {
      flushing.current = false;
    }
  }, [deliver]);

  useEffect(() => {
    if (connected) void flush();
    const onOnline = () => void flush();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [connected, flush]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setError(null);
    setText('');
    const item: Pending = { clientId: newClientId(), body, createdAt: new Date().toISOString() };
    setPending((p) => [...p, item]);
    const result = await deliver(item);
    if (result !== 'retry') setPending((p) => p.filter((x) => x.clientId !== item.clientId));
  }

  async function remove(id: string) {
    if (!window.confirm(t('chat.deleteConfirm'))) return;
    try {
      await api.deleteMessage(matchId, clubId, id);
      setRoom((r) => (r ? { ...r, messages: r.messages.filter((x) => x.id !== id) } : r));
    } catch (err) {
      setError(describeError(err, t));
    }
  }

  const hour = (d: string) => new Date(d).toLocaleTimeString(dateLocale(locale), { hour: '2-digit', minute: '2-digit' });

  return (
    <section aria-labelledby="chat-title" className="flex flex-col gap-2">
      <h2 id="chat-title" className="text-sm font-semibold tracking-wide text-muted uppercase">
        {t('chat.title')}
      </h2>
      {!connected && <p className="text-xs text-danger">{t('chat.reconnecting')}</p>}

      <ol ref={list} className="flex max-h-[50vh] min-h-32 flex-col gap-2 overflow-y-auto rounded-2xl bg-night-2 p-3" aria-live="polite">
        {messages.length === 0 && pending.length === 0 && <li className="m-auto text-sm text-muted">{t('chat.empty')}</li>}
        {messages.map((m) => (
          <li key={m.id} className="flex gap-2">
            <Avatar name={m.author.name} image={m.author.image} size={28} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="truncate text-xs font-semibold">{m.author.name || '—'}</span>
                <time dateTime={m.createdAt} className="shrink-0 text-xs text-muted">
                  {hour(m.createdAt)}
                </time>
                {m.author.id === viewerId || isModerator ? (
                  <button type="button" onClick={() => remove(m.id)} className="ms-auto text-xs text-muted active:text-danger">
                    {t('feed.delete')}
                  </button>
                ) : (
                  <ReportButton type="message" id={m.id} className="ms-auto" />
                )}
              </div>
              <p dir="auto" className="text-sm break-words whitespace-pre-wrap">{m.body}</p>
            </div>
          </li>
        ))}
        {pending.map((p) => (
          <li key={p.clientId} className="flex gap-2 opacity-60">
            <span className="size-7 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <span className="text-xs text-muted">⏳ {t('chat.pending')}</span>
              <p dir="auto" className="text-sm break-words whitespace-pre-wrap">{p.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <form onSubmit={send} className="flex items-end gap-2">
        <label htmlFor="chat-input" className="sr-only">
          {t('chat.placeholder')}
        </label>
        <textarea
          id="chat-input"
          rows={1}
          maxLength={MESSAGE_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder={t('chat.placeholder')}
          className="max-h-32 min-h-12 flex-1 resize-none rounded-xl border border-line bg-night-2 px-3 py-3 text-base text-white placeholder:text-muted focus:border-sky focus:outline-none"
        />
        <button type="submit" disabled={!text.trim()} className="h-12 rounded-full bg-brand px-4 font-semibold disabled:opacity-50">
          {t('chat.send')}
        </button>
      </form>
      {error && <p className="text-sm text-danger">{error}</p>}
    </section>
  );
}
