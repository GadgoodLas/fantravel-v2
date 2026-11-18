// Applique les migrations (server/drizzle) sur la base de DATABASE_URL.
// Lancé automatiquement au démarrage en production (npm start), sans drizzle-kit.
import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { poolConfig } from '../src/db/connection';

// Où l'on se connecte, sans le mot de passe : de quoi diagnostiquer une adresse erronée.
function describeTarget(url = process.env.DATABASE_URL ?? '') {
  try {
    const u = new URL(url);
    return `${u.username || '?'}@${u.hostname}:${u.port || '5432'}${u.pathname}`;
  } catch {
    return 'DATABASE_URL illisible';
  }
}

const pool = new pg.Pool({ ...poolConfig(), max: 1, connectionTimeoutMillis: 15_000 });

migrate(drizzle(pool), { migrationsFolder: 'server/drizzle' })
  .then(() => console.log('✔ Base de données à jour.'))
  .catch((err: Error & { cause?: Error & { code?: string } }) => {
    const cause = err.cause;
    console.error(`✖ Migration impossible (${describeTarget()}) : ${cause ? `${cause.message}${cause.code ? ` [${cause.code}]` : ''}` : err.message}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
