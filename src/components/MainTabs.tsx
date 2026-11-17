// L'app après l'onboarding : en-tête, 3 onglets, barre du bas.
import { useEffect, useState, type ReactNode } from 'react';
import { api, type ClubDetail, type Me, type NextMatch } from '../api';
import { useI18n } from '../i18n';
import { useStoredState } from '../lib/storage';
import { Avatar } from './Avatar';
import { ClubLogo } from './ClubLogo';
import { Feed } from './Feed';
import { MatchCard } from './MatchCard';
import { ProfileSheet } from './ProfileSheet';

type Tab = 'club' | 'match' | 'trip';

interface Props {
  clubId: string;
  me: Me | null;
  signedIn: boolean;
  onChangeClub: () => void;
}

export function MainTabs({ clubId, me, signedIn, onChangeClub }: Props) {
  const { t } = useI18n();
  const [tab, setTab] = useStoredState<Tab>('ft.tab', 'club');
  const [club, setClub] = useState<ClubDetail | null>(null);
  const [next, setNext] = useState<NextMatch | null | undefined>(undefined);
  const [profileOpen, setProfileOpen] = useState(false);

  useEffect(() => {
    setClub(null);
    setNext(undefined);
    api.club(clubId).then(setClub).catch(() => setClub(null));
    api.nextMatch(clubId).then(setNext).catch(() => setNext(null));
  }, [clubId, me?.clubs.length]);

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

      <main className="flex-1 px-4 py-5 pb-28">
        {tab === 'club' && (
          <ClubTab
            club={club}
            clubId={clubId}
            next={next}
            signedIn={signedIn}
            refreshKey={`${me?.id ?? 'anon'}:${me?.clubs.map((c) => c.id).join(',') ?? ''}`}
            onRequestLogin={() => setProfileOpen(true)}
          />
        )}
        {tab === 'match' && <MatchTab next={next} />}
        {tab === 'trip' && <TripTab clubId={clubId} next={next} />}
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
          onClose={() => setProfileOpen(false)}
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
}

function ClubTab({ club, clubId, next, signedIn, refreshKey, onRequestLogin }: ClubTabProps) {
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
            <p className="mt-1 text-sm text-muted">{membersText}</p>
          </div>
        </section>
      )}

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

function MatchTab({ next }: { next: NextMatch | null | undefined }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-5">
      <NextMatchBlock next={next} />
      {next && (
        <button
          type="button"
          disabled
          className="h-14 w-full rounded-full bg-brand text-lg font-bold opacity-50"
          aria-describedby="match-soon"
        >
          {t('match.going')}
        </button>
      )}
      <p id="match-soon" className="text-center text-sm text-muted">
        {t('match.soon')}
      </p>
    </div>
  );
}

function TripTab({ clubId, next }: { clubId: string; next: NextMatch | null | undefined }) {
  const { t } = useI18n();
  if (next === undefined) return <Skeleton />;
  if (next === null) return <p className="py-10 text-center text-muted">{t('match.none')}</p>;

  const isHome = next.home.id === clubId;
  const place = next.stadium?.city ?? next.stadium?.name ?? null;
  const title = isHome ? t('trip.home') : place ? t('trip.away', { place }) : t('trip.awayNoPlace');

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">{title}</h1>
      <MatchCard match={next} />
      <p className="rounded-2xl border border-dashed border-line p-5 text-center text-sm text-muted">{t('trip.soon')}</p>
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
