// Navigateur intégré d'une app (Facebook, Instagram, TikTok…) : Google y refuse la connexion
// (« disallowed_useragent »). On y propose l'email, et d'ouvrir la page dans le vrai navigateur.
export function isInAppBrowser(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  return /FBAN|FBAV|FB_IAB|FBIOS|Instagram|musical_ly|TikTok|Bytedance|Snapchat|Line\//i.test(ua);
}
