// Recherche et choix du club (onboarding et « Changer de club »).
import { useEffect, useState } from 'react';
import { api, type ClubSummary } from '../api';
import { useI18n } from '../i18n';
import { ClubLogo } from './ClubLogo';

export function ClubPicker({ onPick }: { onPick: (club: ClubSummary) => void }) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [clubs, setClubs] = useState<ClubSummary[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .searchClubs(query)
        .then((rows) => {
          if (cancelled) return;
          setClubs(rows);
          setError(false);
        })
        .catch(() => !cancelled && setError(true));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  return (
    <div className="flex flex-col gap-3">
      <label htmlFor="club-search" className="sr-only">
        {t('club.search.label')}
      </label>
      <input
        id="club-search"
        type="search"
        autoComplete="off"
        placeholder={t('club.search.placeholder')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="h-13 w-full rounded-xl border border-line bg-night-2 px-4 text-base text-white placeholder:text-muted focus:border-sky focus:outline-none"
      />
      <p className="text-sm text-muted">{t('club.search.hint')}</p>

      {error && <p className="text-sm text-danger">{t('common.error')}</p>}
      {clubs && clubs.length === 0 && !error && <p className="py-6 text-center text-muted">{t('club.search.empty')}</p>}

      <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-xl bg-night-2">
        {clubs?.map((club) => (
          <li key={club.id}>
            <button
              type="button"
              onClick={() => onPick(club)}
              className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-start text-base active:bg-night-3"
            >
              <ClubLogo name={club.name} url={club.logoUrl} size={36} />
              <span className="font-medium">{club.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
