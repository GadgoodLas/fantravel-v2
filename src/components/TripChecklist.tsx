// « Mon déplacement » : compte à rebours et checklist personnelle, sans compte, gardée sur le téléphone.
import { useEffect, useState } from 'react';
import type { Key } from '../i18n';
import { useI18n } from '../i18n';
import { useStoredState } from '../lib/storage';

interface Props {
  matchId: string;
  kickoffAt: string;
  away: boolean;
  hasBannedItems: boolean;
}

function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function TripChecklist({ matchId, kickoffAt, away, hasBannedItems }: Props) {
  const { t } = useI18n();
  const [done, setDone] = useStoredState<string[]>(`ft.checklist.${matchId}`, []);
  const now = useNow(60_000);

  const items: { id: string; key: Key }[] = [
    { id: 'ticket', key: 'checklist.ticket' },
    { id: 'id', key: 'checklist.id' },
    ...(away ? [{ id: 'travel', key: 'checklist.travel' as Key }] : []),
    { id: 'meetup', key: 'checklist.meetup' },
    { id: 'offline', key: 'checklist.offline' },
    ...(hasBannedItems ? [{ id: 'banned', key: 'checklist.banned' as Key }] : []),
    { id: 'battery', key: 'checklist.battery' },
    { id: 'colours', key: 'checklist.colours' },
  ];
  const count = items.filter((i) => done.includes(i.id)).length;

  const left = new Date(kickoffAt).getTime() - now;
  if (left < -3 * 3_600_000) return null; // match terminé
  const days = Math.floor(left / 86_400_000);
  const hours = Math.floor((left % 86_400_000) / 3_600_000);
  const minutes = Math.floor((left % 3_600_000) / 60_000);
  const countdown =
    left <= 0 ? t('countdown.now') : days > 0 ? t('countdown.days', { d: days, h: hours }) : t('countdown.hours', { h: hours, m: minutes });

  function toggle(id: string) {
    setDone(done.includes(id) ? done.filter((d) => d !== id) : [...done, id]);
  }

  return (
    <section aria-labelledby="checklist-title" className="rounded-2xl bg-night-2 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="checklist-title" className="text-lg font-bold">
          🧳 {t('checklist.title')}
        </h2>
        <span className="text-sm text-muted">
          {count}/{items.length}
        </span>
      </div>
      <p className="mt-1 font-semibold text-sky" aria-live="polite">
        ⏱️ {countdown}
      </p>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-night" aria-hidden="true">
        <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${(count / items.length) * 100}%` }} />
      </div>
      <ul className="mt-3 flex flex-col">
        {items.map((item) => {
          const checked = done.includes(item.id);
          return (
            <li key={item.id}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1">
                <input type="checkbox" checked={checked} onChange={() => toggle(item.id)} className="h-5 w-5 shrink-0 accent-[var(--color-brand)]" />
                <span className={checked ? 'text-muted line-through' : ''}>{t(item.key)}</span>
              </label>
            </li>
          );
        })}
      </ul>
      {count === items.length && <p className="mt-2 text-center font-semibold">{t('checklist.ready')}</p>}
    </section>
  );
}
