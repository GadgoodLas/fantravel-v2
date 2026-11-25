// Moyens de connexion : Google, et lien magique si le serveur sait envoyer des emails.
import { useEffect, useState, type FormEvent } from 'react';
import { api, type AppConfig } from '../api';
import { sendMagicLink, signInWithGoogle } from '../authClient';
import { useI18n } from '../i18n';
import { isInAppBrowser } from '../lib/inApp';

export function LoginOptions() {
  const inApp = isInAppBrowser();
  const { t } = useI18n();
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

  useEffect(() => {
    api
      .config()
      .then(setConfig)
      .catch(() => setConfig({ auth: { google: true, magicLink: false }, uploads: { images: false }, push: { publicKey: null } }));
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setState('sending');
    const { error } = await sendMagicLink(email.trim());
    setState(error ? 'error' : 'sent');
  }

  return (
    <div className="flex flex-col gap-3">
      {inApp && <p className="rounded-xl border border-sky/40 bg-sky/10 p-3 text-sm">{t('auth.inApp')}</p>}
      <button
        type="button"
        hidden={inApp && Boolean(config?.auth.magicLink)}
        onClick={() => signInWithGoogle()}
        className="flex h-13 w-full items-center justify-center gap-3 rounded-full bg-white text-base font-semibold text-night active:bg-slate-200"
      >
        <GoogleMark />
        {t('auth.google')}
      </button>

      {config?.auth.magicLink && (
        <>
          <p className="text-center text-sm text-muted">{t('auth.or')}</p>
          {state === 'sent' ? (
            <p className="rounded-xl bg-night-2 p-4 text-sm">{t('auth.email.sent', { email })}</p>
          ) : (
            <form onSubmit={onSubmit} className="flex flex-col gap-2">
              <label htmlFor="login-email" className="text-sm font-medium">
                {t('auth.email.label')}
              </label>
              <input
                id="login-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                required
                placeholder={t('auth.email.placeholder')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-13 w-full rounded-xl border border-line bg-night-2 px-4 text-base text-white placeholder:text-muted focus:border-sky focus:outline-none"
              />
              <button
                type="submit"
                disabled={state === 'sending'}
                className="h-13 w-full rounded-full border border-line text-base font-semibold active:bg-night-3 disabled:opacity-60"
              >
                {state === 'sending' ? t('auth.email.sending') : t('auth.email.send')}
              </button>
              {state === 'error' && <p className="text-sm text-danger">{t('auth.email.error')}</p>}
            </form>
          )}
        </>
      )}
      <p className="text-xs leading-relaxed text-muted">
        {t('legal.consent.before')}{' '}
        <a href="/conditions.html" target="_blank" rel="noreferrer" className="text-sky underline">
          {t('legal.terms')}
        </a>{' '}
        {t('legal.and')}{' '}
        <a href="/confidentialite.html" target="_blank" rel="noreferrer" className="text-sky underline">
          {t('legal.privacy')}
        </a>
        .
      </p>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
