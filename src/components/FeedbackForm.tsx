// « Donner mon avis » : un bug, une idée, en quelques mots. Ouvert à tous, même sans compte.
import { useState } from 'react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { describeError } from '../lib/errors';

// Où était la personne : de quoi reproduire un bug sans lui poser de questions.
function currentContext(clubName: string | null): string {
  let tab: string;
  try {
    tab = JSON.parse(window.localStorage.getItem('ft.tab') ?? '""') as string;
  } catch {
    tab = '';
  }
  return [`club : ${clubName ?? '—'}`, `onglet : ${tab || '—'}`, `page : ${window.location.pathname}`, `langue : ${navigator.language}`].join(' · ');
}

export function FeedbackForm({ clubName }: { clubName: string | null }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setState('sending');
    setError(null);
    try {
      await api.sendFeedback(message.trim(), currentContext(clubName));
      setState('sent');
      setMessage('');
    } catch (err) {
      setError(describeError(err, t));
      setState('idle');
    }
  }

  if (state === 'sent') {
    return <p className="rounded-2xl bg-night-2 p-4 text-sm">🙏 {t('feedback.thanks')}</p>;
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="h-11 w-full rounded-full bg-night-2 text-sm">
        💬 {t('feedback.open')}
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-night-2 p-3">
      <label htmlFor="feedback-message" className="text-sm text-muted">
        {t('feedback.label')}
      </label>
      <textarea
        id="feedback-message"
        value={message}
        maxLength={2000}
        rows={4}
        onChange={(e) => setMessage(e.target.value)}
        placeholder={t('feedback.placeholder')}
        className="rounded-xl border border-line bg-night p-3 text-base text-white placeholder:text-muted focus:border-sky focus:outline-none"
      />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setOpen(false)} className="h-11 rounded-full bg-night-3 text-sm">
          {t('common.cancel')}
        </button>
        <button
          type="button"
          disabled={state === 'sending' || message.trim().length < 5}
          onClick={send}
          className="h-11 rounded-full bg-brand text-sm font-semibold disabled:opacity-50"
        >
          {state === 'sending' ? t('feedback.sending') : t('feedback.send')}
        </button>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}
