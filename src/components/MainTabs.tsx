// L'app après l'onboarding : en-tête, 3 onglets, barre du bas.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { getSocket } from '../lib/socket';
import { countMatchView, countPageView } from '../lib/audience';
import { clubInviteUrl } from '../lib/deepLink';
import { ShareButton } from './ShareButton';
import { ModeratorCall } from './ModeratorCall';
import { api, type ClubDetail, type Me, type NextMatch } from '../api';
import { useI18n } from '../i18n';
import { useStoredState } from '../lib/storage';
import { Avatar } from './Avatar';
import { ClubLogo } from './ClubLogo';
import { Feed } from './Feed';
import { MatchCard } from './MatchCard';
import { MatchRoom } from './MatchRoom';
import { GoingCount, goingShown } from './GoingCount';
import { TripTab } from './TripTab';
import { saveFollowIntent, takeFollowIntent } from '../lib/follow';
import { useOnline } from '../lib/offline';
import { ProfileSheet } from './ProfileSheet';

type Tab = 'club' | 'match' | 'trip';

interface Props {
  clubId: string;
  adminView: boolean;
  onAdminView: (clubId: string | null) => void;
  me: Me | null;
  // Nombre de rattachements « invité → compte » faits : le salon se recharge après chacun.
  claims: number;
  signedIn: boolean;
  onChangeClub: () => void;
}

export function MainTabs({ clubId, adminView, onAdminView, me, claims, signedIn, onChangeClub }: Props) {
  const { t } = useI18n();
  const [tab, setTab] = useStoredState<Tab>('ft.tab', 'club');
  const [club, setClub] = useState<ClubDetail | null>(null);
  const [next, setNext] = useState<NextMatch | null | undefined>(undefined);
  const [profileOpen, setProfileOpen] = useState(false);
  // Ouvert depuis l'appel « Deviens modérateur » : le profil s'ouvre sur la partie Modération.
  const [profileFocus, setProfileFocus] = useState<'moderation' | null>(null);
  const isModeratorHere = Boolean(me?.isAdmin || me?.clubs.some((c) => c.id === clubId && c.role === 'moderator'));
  const callModerator = club && !club.hasModerator && !isModeratorHere ? club.name : null;
  const becomeModerator = () => {
    setProfileFocus('moderation');
    setProfileOpen(true);
  };
  const online = useOnline();
  const setGoingCount = useCallback((goingCount: number) => setNext((n) => (n && n.goingCount !== goingCount ? { ...n, goingCount } : n)), []);

  // Une page vue par onglet affiché (mesure d'audience anonyme).
  useEffect(() => {
    countPageView();
  }, [tab]);

  // Ouverture depuis une notification (« /?tab=match ») : on va sur l'onglet, puis on nettoie l'adresse.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const wanted = params.get('tab');
    if (wanted === 'club' || wanted === 'match' || wanted === 'trip') {
      setTab(wanted);
      params.delete('tab');
      const rest = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : ''));
    }
  }, [setTab]);

  useEffect(() => {
    setClub(null);
    setNext(undefined);
    api.club(clubId).then(setClub).catch(() => setClub(null));
    api.nextMatch(clubId).then(setNext).catch(() => setNext(null));
  }, [clubId, me?.clubs.length]);

  // « Préviens-moi » touché avant la connexion : enregistré dès que le compte est membre du club.
  const [follows, setFollows] = useState(0);
  const awayMatchId = next && next.away.id === clubId ? next.id : null;
  const memberHere = Boolean(me?.clubs.some((c) => c.id === clubId));
  useEffect(() => {
    if (!awayMatchId || !memberHere || !takeFollowIntent(awayMatchId)) return;
    api
      .followTrip(awayMatchId, true)
      .then(() => setFollows((n) => n + 1))
      .catch(() => saveFollowIntent(awayMatchId)); // réessayé à la prochaine ouverture
  }, [awayMatchId, memberHere]);

  // Pendant un match : score et période à jour. En direct via le salon quand il est ouvert,
  // et par une vérification légère chaque minute (lecture en base, sans coût d'API).
  const nextId = next?.id ?? null;
  const kickoffAt = next?.kickoffAt ?? null;
  // La carte du match est affichée (tous les onglets la montrent).
  useEffect(() => {
    if (nextId) countMatchView();
  }, [nextId]);
  useEffect(() => {
    if (!nextId || !kickoffAt) return;
    const socket = getSocket();
    const onUpdate = (u: { id: string; status: string; homeScore: number | null; awayScore: number | null }) =>
      setNext((n) => (n && n.id === u.id ? { ...n, status: u.status, homeScore: u.homeScore, awayScore: u.awayScore } : n));
    socket.on('match:update', onUpdate);

    const kickoff = new Date(kickoffAt).getTime();
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (now < kickoff - 15 * 60_000 || now > kickoff + 3 * 3_600_000 || document.hidden) return;
      api
        .nextMatch(clubId)
        .then((fresh) => fresh && setNext(fresh))
        .catch(() => undefined);
    }, 60_000);
    return () => {
      socket.off('match:update', onUpdate);
      window.clearInterval(timer);
    };
  }, [nextId, kickoffAt, clubId]);

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-night/95 px-4 pt-[max(env(safe-area-inset-top),12px)] pb-3 backdrop-blur">
        {club ? <ClubLogo name={club.name} url={club.logoUrl} size={32} /> : <span className="size-8" />}
        <span className="flex-1 truncate text-lg font-semibold">{club?.name ?? ''}</span>
        <button
          type="button"
          onClick={() => setProfileOpen(true)}
          aria-label={t('profile.open')}
          className="grid size-10 place-items-center overflow-hidden rounded-full bg-night-3"
        >
          <Avatar name={me?.name || me?.email || '?'} image={me?.image ?? null} size={40} />
        </button>
      </header>

      {adminView && (
        <div role="status" className="flex items-center gap-2 bg-sky/15 px-4 py-2 text-sm">
          <span className="flex-1 truncate">🛡️ {t('admin.viewing', { club: club?.name ?? '…' })}</span>
          <button type="button" onClick={() => onAdminView(null)} className="h-9 shrink-0 font-semibold text-sky">
            {t('admin.viewBack')}
          </button>
        </div>
      )}

      {!online && (
        <p role="status" className="bg-danger/15 px-4 py-2 text-center text-sm text-danger">
          {t('offline.banner')}
        </p>
      )}

      <main className="flex-1 px-4 py-5 pb-28">
        {tab !== 'trip' && next?.awayStatus === 'banned' && next.away.id === clubId && (
          <p role="status" className="mb-4 rounded-2xl border border-danger bg-danger/15 p-4 text-center font-semibold text-danger">
            ⛔ {t('away.status.banned')}
          </p>
        )}
        {tab === 'club' && (
          <ClubTab
            club={club}
            clubId={clubId}
            next={next}
            signedIn={signedIn}
            refreshKey={`${me?.id ?? 'anon'}:${me?.clubs.map((c) => c.id).join(',') ?? ''}`}
            onRequestLogin={() => setProfileOpen(true)}
            callModerator={callModerator}
            onBecomeModerator={becomeModerator}
            onOpenMatch={() => setTab('match')}
          />
        )}
        {tab === 'match' && (
          <MatchRoom
            clubId={clubId}
            clubName={club?.name ?? ''}
            next={next}
            refreshKey={`${me?.id ?? 'anon'}:${me?.clubs.map((c) => `${c.id}:${c.role}`).join(',') ?? ''}:${claims}`}
            onRequestLogin={() => setProfileOpen(true)}
            callModerator={callModerator}
            onBecomeModerator={becomeModerator}
            onGoingCount={setGoingCount}
          />
        )}
        {tab === 'trip' && (
          <TripTab
            clubId={clubId}
            next={next}
            signedIn={signedIn}
            refreshKey={`${me?.id ?? 'anon'}:${me?.clubs.map((c) => `${c.id}:${c.role}`).join(',') ?? ''}:${follows}`}
            onRequestLogin={() => setProfileOpen(true)}
          />
        )}
      </main>

      <nav
        aria-label="Navigation"
        className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-night/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        <div className="mx-auto grid max-w-md grid-cols-3">
          <TabButton active={tab === 'club'} onClick={() => setTab('club')} label={t('tabs.club')} icon={<IconShield />} />
          <TabButton active={tab === 'match'} onClick={() => setTab('match')} label={t('tabs.match')} icon={<IconBall />} />
          <TabButton active={tab === 'trip'} onClick={() => setTab('trip')} label={t('tabs.trip')} icon={<IconPin />} />
        </div>
      </nav>

      {profileOpen && (
        <ProfileSheet
          me={me}
          signedIn={signedIn}
          club={club}
          goingCount={next?.goingCount ?? null}
          focus={profileFocus}
          onClose={() => {
            setProfileOpen(false);
            setProfileFocus(null);
          }}
          onAdminView={(id) => {
            setProfileOpen(false);
            onAdminView(id);
          }}
          onChangeClub={() => {
            setProfileOpen(false);
            onChangeClub();
          }}
        />
      )}
    </div>
  );
}

function TabButton({ active, onClick, label, icon }: { active: boolean; onClick: () => void; label: string; icon: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium ${active ? 'text-sky' : 'text-muted'}`}
    >
      {icon}
      {label}
    </button>
  );
}

// ---------- Onglets ----------

interface ClubTabProps {
  club: ClubDetail | null;
  clubId: string;
  next: NextMatch | null | undefined;
  signedIn: boolean;
  refreshKey: string;
  onRequestLogin: () => void;
  callModerator: string | null;
  onBecomeModerator: () => void;
  onOpenMatch: () => void;
}

function ClubTab({ club, clubId, next, signedIn, refreshKey, onRequestLogin, callModerator, onBecomeModerator, onOpenMatch }: ClubTabProps) {
  const { t } = useI18n();
  const members = club?.memberCount ?? 0;
  const membersText =
    members === 0 ? t('club.members.zero') : members === 1 ? t('club.members.one') : t('club.members.many', { n: members });

  return (
    <div className="flex flex-col gap-5">
      {club && (
        <section className="flex items-center gap-4">
          <ClubLogo name={club.name} url={club.logoUrl} size={64} />
          <div>
            <h1 className="text-2xl leading-tight font-bold">{club.name}</h1>
            {/* « Sois le premier supporter » contredirait « 23 supporters y vont » (des invités, sans compte). */}
            {(members > 0 || !goingShown(next?.goingCount ?? 0)) && <p className="mt-1 text-sm text-muted">{membersText}</p>}
          </div>
        </section>
      )}
      {/* Sous le nom du club, avant tout le reste : visible sans défiler. */}
      {next?.goingCount !== undefined && <GoingCount count={next.goingCount} onOpen={onOpenMatch} />}
      {club && (
        <ShareButton
          url={clubInviteUrl(club.id)}
          title={t('share.inviteTitle', { club: club.name })}
          text={t('share.inviteText', { club: club.name })}
          label={t('share.invite')}
        />
      )}
      {callModerator && <ModeratorCall clubName={callModerator} onBecome={onBecomeModerator} />}

      <section>
        <h2 className="mb-2 text-sm font-semibold tracking-wide text-muted uppercase">{t('match.next')}</h2>
        <NextMatchBlock next={next} />
      </section>

      <Feed
        clubId={clubId}
        clubName={club?.name ?? ''}
        signedIn={signedIn}
        refreshKey={refreshKey}
        onRequestLogin={onRequestLogin}
      />
    </div>
  );
}

function NextMatchBlock({ next }: { next: NextMatch | null | undefined }) {
  const { t } = useI18n();
  if (next === undefined) return <Skeleton />;
  if (next === null) return <p className="rounded-2xl bg-night-2 p-5 text-center text-muted">{t('match.none')}</p>;
  return <MatchCard match={next} />;
}

function Skeleton() {
  return <div className="h-48 animate-pulse rounded-2xl bg-night-2" aria-hidden="true" />;
}

// ---------- Icônes (traits simples, 24 px) ----------

function IconShield() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6l7-3z" strokeLinejoin="round" />
    </svg>
  );
}

function IconBall() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7l4 3-1.5 4.5h-5L8 10l4-3z" strokeLinejoin="round" />
    </svg>
  );
}

function IconPin() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 21s-7-6.2-7-11.5A7 7 0 0119 9.5C19 14.8 12 21 12 21z" strokeLinejoin="round" />
      <circle cx="12" cy="9.5" r="2.5" />
    </svg>
  );
}
