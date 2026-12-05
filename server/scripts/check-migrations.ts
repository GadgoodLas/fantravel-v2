// Garde-fous sur les migrations (npm run check:migrations, lancé par la CI).
//
// 1. Une migration déjà fusionnée ne se modifie plus : la prod ne la rejouera jamais.
//    Seuls des fichiers nouveaux sont acceptés, et _journal.json ne peut que s'allonger,
//    avec des dates (`when`) plus récentes que la dernière migration de la base de référence :
//    sinon Drizzle saute la migration en prod, sans erreur.
// 2. Les nouvelles migrations doivent passer sur une base qui a déjà des données :
//    migrations de la référence, quelques lignes dans chaque table, puis migrations de la branche.
//    Attrape les NOT NULL sans valeur par défaut, les conversions de type impossibles, etc.
//
// Usage : tsx server/scripts/check-migrations.ts [référence]   (par défaut origin/main)
// Base utilisée pour l'étape 2 : MIGRATION_CHECK_DATABASE_URL, dont le nom doit finir par « _migcheck ».
// Elle est effacée et recréée à chaque lancement.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

const FOLDER = 'server/drizzle';
const JOURNAL = `${FOLDER}/meta/_journal.json`;
const ROWS_PER_TABLE = 3;

interface JournalEntry {
  idx: number;
  when: number;
  tag: string;
}

const errors: string[] = [];
const fail = (message: string) => errors.push(message);

function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function journalEntries(text: string): JournalEntry[] {
  return (JSON.parse(text) as { entries: JournalEntry[] }).entries;
}

// ---------- 1. Fichiers ----------

function checkFiles(base: string): void {
  // Comparé au dossier de travail : les modifications pas encore commitées comptent aussi.
  const diff = git('diff', '--name-status', '--no-renames', base, '--', FOLDER).trim();
  for (const line of diff ? diff.split('\n') : []) {
    const [status, file] = line.split('\t');
    if (status === 'A') continue;
    if (file === JOURNAL && status === 'M') continue;
    fail(`${file} : ${status === 'D' ? 'supprimé' : 'modifié'} alors qu'il est déjà sur la référence. Crée une nouvelle migration à la place.`);
  }

  const before = journalEntries(git('show', `${base}:${JOURNAL}`));
  const after = journalEntries(readFileSync(JOURNAL, 'utf8'));
  before.forEach((entry, i) => {
    const now = after[i];
    if (!now || now.tag !== entry.tag || now.when !== entry.when) {
      fail(`_journal.json : l'entrée ${entry.tag} a été modifiée ou déplacée. Le journal ne peut que s'allonger.`);
    }
  });
  const lastWhen = Math.max(...before.map((e) => e.when));
  for (const entry of after.slice(before.length)) {
    if (entry.when <= lastWhen) {
      fail(`${entry.tag} : sa date (${entry.when}) n'est pas plus récente que la dernière migration en place (${lastWhen}). Drizzle l'ignorerait en prod : régénère-la.`);
    }
  }

  // Chaque entrée du journal a son fichier SQL, et inversement.
  const sqlFiles = new Set(readdirSync(FOLDER).filter((f) => f.endsWith('.sql')).map((f) => f.slice(0, -4)));
  const tags = new Set(after.map((e) => e.tag));
  for (const tag of tags) if (!sqlFiles.has(tag)) fail(`${tag} : dans _journal.json, mais ${FOLDER}/${tag}.sql manque.`);
  for (const file of sqlFiles) if (!tags.has(file)) fail(`${FOLDER}/${file}.sql : absent de _journal.json, il ne serait jamais appliqué.`);
}

// ---------- 2. Migrations sur une base remplie ----------

// Copie le dossier des migrations tel qu'il est dans la référence.
function extractBaseFolder(base: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'migrations-'));
  for (const file of git('ls-tree', '-r', '--name-only', base, '--', FOLDER).trim().split('\n')) {
    const target = join(dir, file.slice(FOLDER.length + 1));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, execFileSync('git', ['show', `${base}:${file}`]));
  }
  return dir;
}

async function recreateDatabase(url: URL): Promise<void> {
  const name = url.pathname.slice(1);
  if (!name.endsWith('_migcheck')) throw new Error(`Refus : la base de contrôle doit finir par « _migcheck » (reçu « ${name} »).`);
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    await client.query(`drop database if exists "${name}" with (force)`);
    await client.query(`create database "${name}"`);
  } finally {
    await client.end();
  }
}

async function runMigrations(url: string, folder: string): Promise<void> {
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: folder });
  } finally {
    await pool.end();
  }
}

interface Column {
  table: string;
  name: string;
  type: string; // data_type
  udt: string; // udt_name (nom de l'enum, `_text` pour un tableau…)
  nullable: boolean;
  skip: boolean; // identité ou colonne calculée : Postgres la remplit
}

interface ForeignKey {
  table: string;
  column: string;
  refTable: string;
  refColumn: string;
}

// Une valeur plausible pour une colonne, différente d'une ligne à l'autre (index uniques).
function sampleValue(col: Column, row: number, enums: Map<string, string[]>): unknown {
  const tag = `${row}-${randomUUID().slice(0, 8)}`;
  switch (col.type) {
    case 'uuid':
      return randomUUID();
    case 'text':
    case 'character varying':
    case 'character':
    case 'citext':
      return col.name.toLowerCase().includes('email') ? `controle-${tag}@exemple.test` : `${col.name}-${tag}`;
    case 'smallint':
    case 'integer':
      return row + 1;
    case 'bigint':
      return 1_000_000 + Math.floor(Math.random() * 1_000_000_000);
    case 'numeric':
    case 'real':
    case 'double precision':
      return row + 1.5;
    case 'boolean':
      return row % 2 === 0;
    case 'timestamp with time zone':
    case 'timestamp without time zone':
    case 'date':
      return new Date(Date.now() - row * 86_400_000);
    case 'json':
    case 'jsonb':
      return JSON.stringify({ controle: row });
    case 'inet':
      return `127.0.0.${row + 1}`;
    case 'bytea':
      return Buffer.from([row]);
    case 'ARRAY':
      return [];
    case 'USER-DEFINED': {
      const values = enums.get(col.udt);
      if (values?.length) return values[row % values.length];
      return null;
    }
    default:
      return null;
  }
}

async function fillDatabase(url: string): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { rows: columnRows } = await client.query<{
      table_name: string;
      column_name: string;
      data_type: string;
      udt_name: string;
      is_nullable: string;
      is_identity: string;
      is_generated: string;
    }>(`
      select c.table_name, c.column_name, c.data_type, c.udt_name, c.is_nullable, c.is_identity, c.is_generated
      from information_schema.columns c
      join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
      where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
      order by c.table_name, c.ordinal_position`);
    const columns: Column[] = columnRows.map((r) => ({
      table: r.table_name,
      name: r.column_name,
      type: r.data_type,
      udt: r.udt_name,
      nullable: r.is_nullable === 'YES',
      skip: r.is_identity === 'YES' || r.is_generated === 'ALWAYS',
    }));

    const { rows: enumRows } = await client.query<{ name: string; value: string }>(`
      select t.typname as name, e.enumlabel as value
      from pg_type t join pg_enum e on e.enumtypid = t.oid
      order by t.typname, e.enumsortorder`);
    const enums = new Map<string, string[]>();
    for (const { name, value } of enumRows) enums.set(name, [...(enums.get(name) ?? []), value]);

    // Clés étrangères à une colonne (les seules du schéma).
    const { rows: fkRows } = await client.query<ForeignKey>(`
      select cl.relname as "table", a.attname as "column", rc.relname as "refTable", ra.attname as "refColumn"
      from pg_constraint k
      join pg_class cl on cl.oid = k.conrelid
      join pg_namespace n on n.oid = cl.relnamespace
      join pg_class rc on rc.oid = k.confrelid
      join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
      join pg_attribute ra on ra.attrelid = k.confrelid and ra.attnum = k.confkey[1]
      where k.contype = 'f' and n.nspname = 'public' and array_length(k.conkey, 1) = 1`);

    const tables = [...new Set(columns.map((c) => c.table))];
    const fksOf = (table: string) => fkRows.filter((fk) => fk.table === table);

    // Ordre d'insertion : une table après celles qu'elle référence (hors références à elle-même).
    const ordered: string[] = [];
    const remaining = new Set(tables);
    while (remaining.size) {
      const ready = [...remaining].filter((t) => fksOf(t).every((fk) => fk.refTable === t || !remaining.has(fk.refTable)));
      if (!ready.length) throw new Error(`Références circulaires entre tables : ${[...remaining].join(', ')}`);
      for (const t of ready.sort()) {
        ordered.push(t);
        remaining.delete(t);
      }
    }

    // Une transaction, et un point de reprise par ligne : un échec n'annule que sa ligne.
    await client.query('begin');
    const inserted = new Map<string, Record<string, unknown>[]>();
    const problems: string[] = [];
    for (const table of ordered) {
      const tableColumns = columns.filter((c) => c.table === table && !c.skip);
      const rows: Record<string, unknown>[] = [];
      for (let row = 0; row < ROWS_PER_TABLE; row++) {
        const values: Record<string, unknown> = {};
        for (const col of tableColumns) {
          const fk = fksOf(table).find((f) => f.column === col.name);
          if (fk) {
            const parents = inserted.get(fk.refTable) ?? [];
            values[col.name] = fk.refTable === table || !parents.length ? null : parents[row % parents.length][fk.refColumn];
          } else {
            values[col.name] = sampleValue(col, row, enums);
          }
        }
        const names = Object.keys(values);
        const sql = `insert into "${table}" (${names.map((n) => `"${n}"`).join(', ')})
          values (${names.map((_, i) => `$${i + 1}`).join(', ')}) returning *`;
        try {
          await client.query('savepoint ligne');
          const { rows: back } = await client.query(sql, Object.values(values));
          rows.push(back[0] as Record<string, unknown>);
        } catch (err) {
          await client.query('rollback to savepoint ligne');
          problems.push(`${table} : ${(err as Error).message}`);
          break;
        }
      }
      inserted.set(table, rows);
    }
    await client.query('commit');

    const empty = ordered.filter((t) => !inserted.get(t)?.length);
    console.log(`  ${ordered.length - empty.length}/${ordered.length} tables remplies (${ROWS_PER_TABLE} lignes chacune).`);
    // Une table vide affaiblit le contrôle : on préfère le savoir et améliorer le remplissage.
    for (const problem of problems) fail(`Remplissage impossible, ${problem}`);
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function checkOnData(base: string, url: string): Promise<void> {
  const target = new URL(url);
  await recreateDatabase(target);

  const baseFolder = extractBaseFolder(base);
  try {
    console.log(`  Migrations de ${base}…`);
    await runMigrations(url, baseFolder);
  } finally {
    rmSync(baseFolder, { recursive: true, force: true });
  }

  console.log('  Remplissage…');
  await fillDatabase(url);

  console.log('  Migrations de la branche…');
  try {
    await runMigrations(url, FOLDER);
  } catch (err) {
    const cause = (err as Error & { cause?: Error }).cause;
    fail(`Les migrations de la branche échouent sur une base qui a des données : ${cause?.message ?? (err as Error).message}`);
    return;
  }

  // Chaque migration du journal doit avoir été appliquée (sinon Drizzle l'a sautée).
  const check = new pg.Client({ connectionString: url });
  await check.connect();
  try {
    const { rows } = await check.query<{ n: string }>('select count(*) as n from drizzle.__drizzle_migrations');
    const expected = journalEntries(readFileSync(JOURNAL, 'utf8')).length;
    if (Number(rows[0].n) !== expected) {
      fail(`${rows[0].n} migrations appliquées sur ${expected} du journal : Drizzle en a sauté (dates « when » dans le désordre ?).`);
    }
  } finally {
    await check.end();
  }
}

// ---------- Lancement ----------

async function main(): Promise<void> {
  const ref = process.argv[2] || 'origin/main';
  // Point de départ de la branche : ce qui est déjà en place quand elle sera fusionnée.
  const base = git('merge-base', ref, 'HEAD').trim();
  console.log(`Contrôle des migrations par rapport à ${ref} (${base.slice(0, 7)})`);

  console.log('1. Fichiers déjà fusionnés intacts');
  checkFiles(base);

  const url = process.env.MIGRATION_CHECK_DATABASE_URL;
  if (url) {
    console.log('2. Migrations sur une base remplie');
    await checkOnData(base, url);
  } else {
    console.log('2. Ignoré : MIGRATION_CHECK_DATABASE_URL non définie.');
  }

  if (errors.length) {
    console.error(`\n✖ ${errors.length} problème(s) :`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exitCode = 1;
  } else {
    console.log('\n✔ Migrations OK.');
  }
}

main().catch((err: Error) => {
  console.error(`✖ ${err.message}`);
  process.exitCode = 1;
});
