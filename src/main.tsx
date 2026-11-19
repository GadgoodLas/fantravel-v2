import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { applyDeepLink } from './lib/deepLink';

// Lien partagé (/m/…, /c/…, ?src=…) : appliqué avant le premier affichage.
applyDeepLink();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Hors-ligne : seulement dans la version compilée (le serveur de dev change le code à chaque modification).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
