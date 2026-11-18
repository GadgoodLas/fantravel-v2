// Tests de bout en bout : l'app compilée + le vrai serveur + une vraie base Postgres,
// pilotés dans un Chrome mobile. Lancement : `npm run build && npm run e2e`.
import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;
const BASE_URL = `http://localhost:${PORT}`; // même valeur que e2e/helpers.ts

export default defineConfig({
  testDir: 'e2e',
  // Une base partagée, remise à zéro par chaque test : un test à la fois.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Pixel 7'],
    baseURL: BASE_URL,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    // Le service worker (cache hors-ligne) fausserait les tests : il a ses propres vérifications.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npx tsx server/scripts/migrate.ts && npx tsx server/src/index.ts',
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 90_000,
    env: {
      NODE_ENV: 'test',
      PORT: String(PORT),
      DATABASE_URL: process.env.E2E_DATABASE_URL ?? 'postgres://fantravel:fantravel@localhost:5432/fantravel_e2e',
      BETTER_AUTH_SECRET: 'secret-de-test-e2e-suffisamment-long-0123456789',
      BETTER_AUTH_URL: BASE_URL,
      APP_URL: BASE_URL,
      GOOGLE_CLIENT_ID: 'e2e',
      GOOGLE_CLIENT_SECRET: 'e2e',
      ADMIN_EMAILS: 'admin@e2e.test',
      E2E_TEST_HOOKS: '1',
      SERVE_STATIC: '1',
      // Rien d'externe pendant les tests.
      RESEND_API_KEY: '',
      HIGHLIGHTLY_API_KEY: '',
      SUPABASE_URL: '',
      SUPABASE_SECRET_KEY: '',
      VAPID_PUBLIC_KEY: '',
      VAPID_PRIVATE_KEY: '',
    },
  },
});
