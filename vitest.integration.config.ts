// Tests d'intégration : l'API complète sur une vraie base Postgres de test (npm run test:integration).
// La base `fantravel_test` est créée et migrée automatiquement, puis vidée avant chaque test.
import { defineConfig } from 'vitest/config';
import { TEST_DATABASE_URL, testEnv } from './vitest.shared';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['server/test/integration/**/*.test.ts'],
    globalSetup: ['server/test/integration/globalSetup.ts'],
    setupFiles: ['server/test/integration/setup.ts'],
    env: { ...testEnv, DATABASE_URL: TEST_DATABASE_URL },
    // Une seule base partagée : les fichiers de test passent l'un après l'autre.
    fileParallelism: false,
    testTimeout: 15_000,
    hookTimeout: 60_000,
  },
});
