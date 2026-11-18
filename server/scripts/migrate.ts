// Applique les migrations (server/drizzle) sur la base de DATABASE_URL.
// Lancé automatiquement au démarrage en production (npm start), sans drizzle-kit.
import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { poolConfig } from '../src/db/connection';

const pool = new pg.Pool({ ...poolConfig(), max: 1 });

migrate(drizzle(pool), { migrationsFolder: 'server/drizzle' })
  .then(() => console.log('✔ Base de données à jour.'))
  .catch((err: Error) => {
    console.error(`✖ Migration impossible : ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
