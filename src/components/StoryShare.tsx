// Après « J'y vais » : partager une image story (Instagram, WhatsApp…) qui fait venir les copains.
import { useState } from 'react';
import type { NextMatch } from '../api';
import { dateLocale, useI18n } from '../i18n';
import { matchShareUrl } from '../lib/deepLink';
import { storyImage } from '../lib/storyImage';

export function StoryShare({ match, clubId, clubName }: { match: NextMatch; clubId: string; clubName: string }) {
  const { t, locale } = useI18n();
  const [state, setState] = useState<'idle' | 'busy' | 'saved' | 'failed'>('idle');

  const isHome = match.home.id === clubId;
  const place = isHome ? (match.stadium?.name ?? null) : (match.stadium?.city ?? match.stadium?.name ?? null);
  const title = place ? t('story.title', { place }) : t('story.titleNoPlace');

  async function share() {
    setState('busy');
    try {
      const kickoff = new Date(match.kickoffAt);
      const day = kickoff.toLocaleDateString(dateLocale(locale), { weekday: 'long', day: 'numeric', month: 'long' });
      const time = kickoff.toLocaleTimeString(dateLocale(locale), { hour: '2-digit', minute: '2-digit' });
      const blob = await storyImage(match, {
        title,
        date: `${day.charAt(0).toUpperCase()}${day.slice(1)} · ${time}`,
        footer: t('story.footer', { club: clubName }),
      });
      const file = new File([blob], 'fantravel-ik-ga.png', { type: 'image/png' });
      const url = matchShareUrl(match.id, clubId).replace('src=partage', 'src=story');
      const text = `${title} ${url}`;
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], text });
          setState('idle');
          return;
        } catch (err) {
          if ((err as DOMException).name === 'AbortError') {
            setState('idle');
            return;
          }
        }
      }
      // Pas de partage de fichiers (ordinateur…) : on télécharge l'image.
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = file.name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      setState('saved');
    } catch {
      setState('failed');
    }
  }

  return (
    <div className="rounded-2xl border border-brand/40 bg-brand/10 p-4 text-center">
      <p className="text-sm text-muted">{t('story.hint')}</p>
      <button
        type="button"
        onClick={share}
        disabled={state === 'busy'}
        className="mt-3 h-12 w-full rounded-full bg-brand font-semibold active:bg-brand-strong disabled:opacity-60"
      >
        📸 {state === 'busy' ? t('story.preparing') : t('story.share')}
      </button>
      {state === 'saved' && <p className="mt-2 text-xs text-sky">{t('story.saved')}</p>}
      {state === 'failed' && <p className="mt-2 text-xs text-danger">{t('common.error')}</p>}
    </div>
  );
}
