import type { NextMatch } from '../api';
import { useI18n } from '../i18n';
import { ClubLogo } from './ClubLogo';

// Statuts Highlightly qui signifient « match en cours ».
const LIVE = /half|extra|penalt|break|in progress|live/i;

export function MatchCard({ match }: { match: NextMatch }) {
  const { t, locale } = useI18n();
  const kickoff = new Date(match.kickoffAt);
  const isLive = LIVE.test(match.status) && kickoff.getTime() <= Date.now();
  const hasScore = match.homeScore !== null && match.awayScore !== null;

  const when = kickoff.toLocaleString(locale === 'fr' ? 'fr-FR' : 'en-GB', {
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
          {match.round ? ` · ${match.round}` : ''}
        </span>
        {isLive && (
          <span className="shrink-0 rounded-full bg-danger/20 px-2 py-0.5 text-xs font-semibold text-danger">
            {t('match.live')}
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
