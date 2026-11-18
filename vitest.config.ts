import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['server/test/**/*.test.ts'],
    // Valeurs factices : ces tests ne parlent ni à Google ni à la base.
    env: {
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret-123',
      GOOGLE_CLIENT_ID: 'test-client-id',
      GOOGLE_CLIENT_SECRET: 'test-client-secret',
      BETTER_AUTH_URL: 'http://localhost:3001',
      APP_URL: 'http://localhost:5173',
      // Clé factice : le lien magique est activé, mais aucun test n'envoie réellement d'email.
      RESEND_API_KEY: 're_test_factice',
      // Supabase factice : l'envoi de photos est « activé », aucun test n'appelle Supabase.
      SUPABASE_URL: 'https://projet-test.supabase.co',
      SUPABASE_SECRET_KEY: 'sb_secret_test_factice',
      DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://test:test@localhost:5432/test',
    },
  },
});
