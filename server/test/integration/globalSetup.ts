// Une fois avant tous les tests d'intégration : crée la base de test si besoin et applique les migrations.
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { TEST_DATABASE_URL } from '../../../vitest.shared';

export default async function setup() {
  const url = new URL(TEST_DATABASE_URL);
  const dbName = url.pathname.slice(1);
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refus : la base de test doit finir par « _test » (reçu « ${dbName} »).`);
  }

  // Création de la base, depuis la base « postgres » du même serveur.
  const admin = new URL(TEST_DATABASE_URL);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.toString() });
  try {
    await client.connect();
  } catch (err) {
    throw new Error(
      `Postgres injoignable (${admin.host}). Lance « npm run db:up » (Docker) avant les tests d'intégration.\n${(err as Error).message}`,
      { cause: err },
    );
  }
  const exists = await client.query('select 1 from pg_database where datname = $1', [dbName]);
  if (exists.rowCount === 0) await client.query(`create database "${dbName}"`);
  await client.end();

  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
  await migrate(drizzle(pool), { migrationsFolder: 'server/drizzle' });
  await pool.end();
}
