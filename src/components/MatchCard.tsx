import { formatRound } from '../lib/round';
import type { NextMatch } from '../api';
import { useI18n, dateLocale } from '../i18n';
import { ClubLogo } from './ClubLogo';

// Statuts Highlightly → libellé affiché. `live` : match en cours (badge rouge).
type StatusKey =
  | 'match.status.firstHalf'
  | 'match.status.halfTime'
  | 'match.status.secondHalf'
  | 'match.status.extraTime'
  | 'match.status.penalties'
  | 'match.status.finished'
  | 'match.status.postponed'
  | 'match.status.cancelled'
  | 'match.status.interrupted'
  | 'match.live';

const STATUS: Record<string, { key: StatusKey; live: boolean }> = {
  'First half': { key: 'match.status.firstHalf', live: true },
  'Half time': { key: 'match.status.halfTime', live: true },
  'Second half': { key: 'match.status.secondHalf', live: true },
  'Extra time': { key: 'match.status.extraTime', live: true },
  'Break time': { key: 'match.status.extraTime', live: true },
  Penalties: { key: 'match.status.penalties', live: true },
  'In progress': { key: 'match.live', live: true },
  Finished: { key: 'match.status.finished', live: false },
  'Finished after penalties': { key: 'match.status.finished', live: false },
  'Finished after extra time': { key: 'match.status.finished', live: false },
  Postponed: { key: 'match.status.postponed', live: false },
  Cancelled: { key: 'match.status.cancelled', live: false },
  Suspended: { key: 'match.status.interrupted', live: true },
  Interrupted: { key: 'match.status.interrupted', live: true },
  Abandoned: { key: 'match.status.interrupted', live: false },
};

export function MatchCard({ match }: { match: NextMatch }) {
  const { t, locale } = useI18n();
  const kickoff = new Date(match.kickoffAt);
  const status = STATUS[match.status];
  const isLive = Boolean(status?.live) && kickoff.getTime() <= Date.now();
  const hasScore = match.homeScore !== null && match.awayScore !== null;

  const when = kickoff.toLocaleString(dateLocale(locale), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <article className="rounded-2xl bg-night-2 p-4">
      <div className="flex items-center justify-between gap-2 text-sm text-muted">
        <span className="truncate">
          {match.competition.name}
          {match.round ? ` · ${formatRound(match.round, t)}` : ''}
        </span>
        {status && (
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${isLive ? 'bg-danger/20 text-danger' : 'bg-night-3 text-muted'}`}
          >
            {isLive && <span className="me-1 inline-block size-1.5 animate-pulse rounded-full bg-danger align-middle" aria-hidden="true" />}
            {t(status.key)}
          </span>
        )}
      </div>

      <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        <Team name={match.home.name} logo={match.home.logoUrl} />
        <span className="text-2xl font-bold tabular-nums">
          {hasScore ? `${match.homeScore} – ${match.awayScore}` : 'vs'}
        </span>
        <Team name={match.away.name} logo={match.away.logoUrl} />
      </div>

      <p className="mt-4 text-center text-base first-letter:uppercase">{when}</p>
      {match.stadium && (
        <p className="mt-1 text-center text-sm text-muted">
          {match.stadium.name}
          {match.stadium.city ? `, ${match.stadium.city}` : ''}
        </p>
      )}
    </article>
  );
}

function Team({ name, logo }: { name: string; logo: string | null }) {
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <ClubLogo name={name} url={logo} size={48} />
      <span className="text-sm leading-tight font-medium">{name}</span>
    </div>
  );
}
