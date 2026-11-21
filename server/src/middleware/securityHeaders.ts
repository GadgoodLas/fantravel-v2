// En-têtes de sécurité envoyés avec chaque réponse : politique de contenu (CSP), anti-cadre,
// HTTPS obligatoire, pas de reniflage de type. Limitent les injections de script et le « clickjacking ».
import type { NextFunction, Request, Response } from 'express';

function websocketOrigins(): string[] {
  // Safari ancien ne compte pas wss:// dans 'self' : on nomme l'adresse officielle.
  const origins = [process.env.CANONICAL_URL, process.env.APP_URL]
    .filter((u): u is string => Boolean(u))
    .map((u) => new URL(u))
    .map((u) => `${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}`);
  return [...new Set(origins)];
}

export function contentSecurityPolicy(): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    // Les styles posés par React (style={…}) passent par le DOM et ne sont pas concernés ; Tailwind est un fichier.
    'style-src': ["'self'", "'unsafe-inline'"],
    // Logos des clubs (highlightly), photos (Supabase Storage), avatars Google.
    'img-src': ["'self'", 'data:', 'blob:', 'https:'],
    'font-src': ["'self'", 'data:'],
    // Logos lus par l'image story ; temps réel du salon.
    'connect-src': ["'self'", 'https://highlightly.net', ...websocketOrigins()],
    'manifest-src': ["'self'"],
    'worker-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}

export function securityHeaders() {
  const csp = contentSecurityPolicy();
  const production = process.env.NODE_ENV === 'production';
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (production) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  };
}
