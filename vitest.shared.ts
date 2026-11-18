// Variables d'environnement factices communes aux tests : rien ne part vers Google, Resend ou Supabase.
export const testEnv = {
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
};

// Base dédiée aux tests d'intégration, jamais la base de développement (son nom doit finir par _test).
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://fantravel:fantravel@localhost:5432/fantravel_test';
