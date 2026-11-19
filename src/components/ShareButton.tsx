// Partager un lien : la feuille de partage du téléphone (WhatsApp, SMS…), sinon copie du lien.
import { useState } from 'react';
import { useI18n } from '../i18n';

export function ShareButton({ url, title, text, label, className = '' }: { url: string; title: string; text: string; label: string; className?: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ url, title, text });
        return;
      } catch (err) {
        if ((err as DOMException).name === 'AbortError') return; // partage annulé
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt(t('share.copyPrompt'), url);
    }
  }

  return (
    <button
      type="button"
      onClick={share}
      className={`flex h-11 items-center justify-center gap-2 rounded-full border border-line px-4 text-sm font-medium active:bg-night-2 ${className}`}
    >
      <span aria-hidden="true">↗</span>
      {copied ? t('share.copied') : label}
    </button>
  );
}
