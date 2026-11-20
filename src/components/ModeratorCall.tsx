// Club sans modérateur : on invite les supporters à le devenir (rendez-vous, fiche du stade, infos du jour J).
import { useI18n } from '../i18n';

export function ModeratorCall({ clubName, onBecome }: { clubName: string; onBecome: () => void }) {
  const { t } = useI18n();
  return (
    <section className="rounded-2xl border border-dashed border-sky/60 bg-sky/10 p-4">
      <p className="font-semibold">🙋 {t('modcall.title', { club: clubName })}</p>
      <p className="mt-1 text-sm text-muted">{t('modcall.text')}</p>
      <button type="button" onClick={onBecome} className="mt-3 h-11 w-full rounded-full bg-brand text-sm font-semibold active:bg-brand-strong">
        {t('modcall.cta')}
      </button>
    </section>
  );
}
