// Email de connexion dans la langue de l'app (transmise par ?lang= dans l'adresse de retour).
import { describe, expect, it } from 'vitest';
import { linkLocale, magicLinkEmail } from '../src/services/email';
import { tr } from '../src/services/push';

const link = (lang?: string) =>
  `https://fantravel.app/api/auth/magic-link/verify?token=abc&callbackURL=${encodeURIComponent(`https://fantravel.app/${lang ? `?lang=${lang}` : ''}`)}`;

describe('email de connexion', () => {
  it('suit la langue de l’app', () => {
    expect(linkLocale(link('nl'))).toBe('nl');
    expect(linkLocale(link('en'))).toBe('en');
    expect(linkLocale(link())).toBe('fr');
    expect(linkLocale(link('xx'))).toBe('fr');
    expect(linkLocale('pas une adresse')).toBe('fr');
  });

  it('écrit l’email en néerlandais, lien compris', () => {
    const email = magicLinkEmail(link('nl'));
    expect(email.subject).toBe('Je inloglink voor FanTravel');
    expect(email.html).toContain('lang="nl"');
    expect(email.html).toContain('Inloggen');
    expect(email.text).toContain(link('nl'));
  });

  it('notifications : le texte de chaque langue', () => {
    expect(tr('nl', { fr: 'Salon', en: 'Room', nl: 'Wedstrijdroom' })).toBe('Wedstrijdroom');
  });
});
