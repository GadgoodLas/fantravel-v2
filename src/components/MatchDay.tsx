// Jour de match : l'étape suivante en grand (rendez-vous, puis stade et entrée visiteurs), lisible d'un coup d'œil dans la rue.
import { useEffect, useState } from 'react';
import { api, type Meetup, type NextMatch, type Stadium } from '../api';
import { dateLocale, useI18n } from '../i18n';
import { mapsUrl, matchDayStep, untilText } from '../lib/matchDay';

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function MatchDay({ match, meetups, away }: { match: NextMatch; meetups: Meetup[]; away: boolean }) {
  const { t, locale } = useI18n();
  const now = useNow();
  const [stadium, setStadium] = useState<Stadium | null>(null);
  // Le rendez-vous le plus proche encore à venir.
  const meetup = [...meetups].sort((a, b) => a.meetAt.localeCompare(b.meetAt)).find((m) => new Date(m.meetAt).getTime() + 30 * 60_000 > now) ?? null;
  const step = matchDayStep(now, match.kickoffAt, meetup?.meetAt ?? null);

  const active = step !== null;
  useEffect(() => {
    if (!active) return;
    api
      .stadium(match.id)
      // Pour un visiteur, l'entrée et l'horaire de ce match priment sur ceux, habituels, du stade.
      .then(({ stadium: s, trip }) =>
        setStadium(s && away && trip ? { ...s, awayGate: trip.entrance ?? s.awayGate, gatesOpenMinutes: trip.gatesOpenMinutes ?? s.gatesOpenMinutes } : s),
      )
      .catch(() => undefined);
  }, [match.id, active, away]);

  if (step === null) return null;
  const time = (iso: string) => new Date(iso).toLocaleTimeString(dateLocale(locale), { hour: '2-digit', minute: '2-digit' });
  const kickoffIn = new Date(match.kickoffAt).getTime() - now;

  return (
    <section aria-labelledby="matchday-title" className="rounded-2xl border-2 border-brand bg-brand/10 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="matchday-title" className="text-lg font-bold">
          ⚽ {t('matchday.title')}
        </h2>
        {step !== 'live' && <span className="text-sm font-semibold text-sky">{t('matchday.kickoffIn', { time: untilText(kickoffIn) })}</span>}
      </div>

      {step === 'meetup' && meetup && (
        <div className="mt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">{t('matchday.next.meetup')}</p>
          <p dir="auto" className="mt-1 text-2xl font-bold">📍 {meetup.placeName}</p>
          <p className="mt-1 text-lg">
            {time(meetup.meetAt)} · {t('matchday.in', { time: untilText(new Date(meetup.meetAt).getTime() - now) })}
          </p>
          <a
            href={mapsUrl(meetup.lat !== null && meetup.lng !== null ? `${meetup.lat},${meetup.lng}` : meetup.placeName)}
            target="_blank"
            rel="noreferrer"
            className="mt-3 flex h-12 items-center justify-center rounded-full bg-brand font-semibold"
          >
            🧭 {t('matchday.route')}
          </a>
        </div>
      )}

      {step === 'stadium' && (
        <div className="mt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">{t('matchday.next.stadium')}</p>
          <p className="mt-1 text-2xl font-bold">🏟️ {stadium?.name ?? match.stadium?.name ?? t('trip.awayNoPlace')}</p>
          {stadium?.awayGate && (
            <p className="mt-2 text-lg">
              <span className="text-muted">{t('trip.awayGate')} : </span>
              <strong>{stadium.awayGate}</strong>
            </p>
          )}
          {stadium?.gatesOpenMinutes != null && (
            <p className="mt-1">
              {t('trip.gatesOpen')} : {time(new Date(new Date(match.kickoffAt).getTime() - stadium.gatesOpenMinutes * 60_000).toISOString())}
            </p>
          )}
          {(stadium || match.stadium) && (
            <a
              href={mapsUrl(
                stadium && stadium.lat !== null && stadium.lng !== null
                  ? `${stadium.lat},${stadium.lng}`
                  : [stadium?.name ?? match.stadium?.name, stadium?.address, stadium?.city ?? match.stadium?.city].filter(Boolean).join(', '),
              )}
              target="_blank"
              rel="noreferrer"
              className="mt-3 flex h-12 items-center justify-center rounded-full bg-brand font-semibold"
            >
              🧭 {t('matchday.route')}
            </a>
          )}
        </div>
      )}

      {step === 'live' && <p className="mt-2 text-lg font-semibold">{t('matchday.live')}</p>}
    </section>
  );
}
