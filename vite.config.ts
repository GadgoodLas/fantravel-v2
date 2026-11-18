import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// /api et /socket.io sont relayés vers le serveur, en dev comme en prévisualisation.
const proxy = {
  '/api': 'http://localhost:3001',
  '/socket.io': { target: 'http://localhost:3001', ws: true },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy },
  // `npm run build && npm run preview` : version compilée, avec le service worker (test du hors-ligne).
  preview: { port: 4173, proxy },
});
