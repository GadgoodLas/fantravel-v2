// Tests unitaires : rapides, sans base de données (npm test).
import { defineConfig } from 'vitest/config';
import { testEnv } from './vitest.shared';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['server/test/*.test.ts'],
    env: {
      ...testEnv,
      // Jamais interrogée par ces tests : le client Postgres ne se connecte qu'à la première requête.
      DATABASE_URL: 'postgres://test:test@localhost:5432/pas_de_base',
    },
  },
});
