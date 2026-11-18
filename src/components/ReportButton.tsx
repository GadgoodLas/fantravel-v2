// « Signaler » : un premier appui demande confirmation (avec un motif facultatif), le second envoie.
import { useState } from 'react';
import { api, type ReportTarget } from '../api';
import { useI18n } from '../i18n';
import { describeError } from '../lib/errors';

export function ReportButton({ type, id, className = '' }: { type: ReportTarget; id: string; className?: string }) {
  const { t } = useI18n();
  const [step, setStep] = useState<'idle' | 'confirm' | 'sending' | 'done'>('idle');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setStep('sending');
    setError(null);
    try {
      await api.report(type, id, reason.trim() || undefined);
      setStep('done');
    } catch (err) {
      setError(describeError(err, t));
      setStep('confirm');
    }
  }

  if (step === 'done') return <span className={`text-xs text-muted ${className}`}>{t('report.done')}</span>;
  if (step === 'idle') {
    return (
      <button type="button" onClick={() => setStep('confirm')} className={`text-xs text-muted active:text-danger ${className}`}>
        {t('report.action')}
      </button>
    );
  }
  return (
    <div className={`flex w-full basis-full flex-col gap-2 rounded-xl bg-night-3 p-3 ${className}`}>
      <label className="text-xs text-muted" htmlFor={`report-${id}`}>
        {t('report.reason')}
      </label>
      <input
        id={`report-${id}`}
        maxLength={200}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        className="h-10 rounded-lg border border-line bg-night px-3 text-sm text-white focus:border-sky focus:outline-none"
      />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setStep('idle')} className="h-9 px-3 text-sm text-muted">
          {t('common.cancel')}
        </button>
        <button
          type="button"
          disabled={step === 'sending'}
          onClick={send}
          className="h-9 rounded-full bg-red-600 px-4 text-sm font-semibold text-white disabled:opacity-60"
        >
          {t('report.send')}
        </button>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}
