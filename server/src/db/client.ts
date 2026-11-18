import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { poolConfig } from './connection';
import * as schema from './schema';

export const pool = new pg.Pool(poolConfig());
export const db = drizzle(pool, { schema });
