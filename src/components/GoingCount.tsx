// « 23 supporters y vont » : le nombre public de présents au prochain match, bien en vue.
// Sous le seuil, pas de chiffre (un petit nombre décourage) : on invite à être parmi les premiers.
// Le nombre affiché est toujours le vrai, jamais arrondi ni gonflé.
import { useI18n } from '../i18n';

export const GOING_THRESHOLD = 3;

interface Props {
  // undefined : pas encore chargé (ou ancienne réponse gardée hors-ligne).
  count: number | undefined;
  // Le supporter de cet appareil y va déjà (compte ou invité).
  youAreGoing?: boolean;
  // Rend le bandeau cliquable (ouvre l'onglet Match).
  onOpen?: () => void;
}

export function goingShown(count: number): boolean {
  return count >= GOING_THRESHOLD;
}

export function GoingCount({ count, youAreGoing = false, onOpen }: Props) {
  const { t, plural } = useI18n();
  if (count === undefined) return <div className="h-12 animate-pulse rounded-2xl bg-night-2" aria-hidden="true" />;

  const shown = goingShown(count);
  const text = shown ? plural('going.count', count) : youAreGoing ? t('going.firstYou') : t('going.first');
  const body = (
    <span className="flex items-center justify-center gap-2">
      <span aria-hidden="true">{shown ? '🔥' : '👋'}</span>
      <span className={shown ? 'text-lg font-bold' : 'text-base font-semibold'}>{text}</span>
    </span>
  );
  const look = 'flex min-h-12 w-full flex-col items-center justify-center gap-0.5 rounded-2xl border border-brand/40 bg-brand/10 px-4 py-2 text-center';

  if (onOpen) {
    return (
      <button type="button" onClick={onOpen} data-testid="going-count" className={`${look} active:bg-brand/20`}>
        {body}
        <span className="text-sm text-sky">
          {t('going.see')} <span className="inline-block rtl:-scale-x-100" aria-hidden="true">›</span>
        </span>
      </button>
    );
  }
  return (
    <p role="status" data-testid="going-count" className={look}>
      {body}
    </p>
  );
}
