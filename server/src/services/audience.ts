// Mesure d'audience anonyme, sans cookie ni identifiant stocké chez le visiteur.
// Voir le schéma (visit_salt, visit_unique, visit_daily) pour le principe.
import { createHash, randomBytes } from 'node:crypto';
import { lt, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { visitDaily, visitSalt, visitSource, visitUnique } from '../db/schema';

const BOT = /bot|crawl|spider|slurp|preview|monitor|headless|lighthouse|curl|wget|python|axios|node-fetch|render/i;

export function isBot(userAgent: string): boolean {
  return !userAgent || BOT.test(userAgent);
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

async function saltFor(day: string): Promise<string> {
  await db.insert(visitSalt).values({ day, salt: randomBytes(32).toString('hex') }).onConflictDoNothing();
  const [row] = await db.select({ salt: visitSalt.salt }).from(visitSalt).where(sql`${visitSalt.day} = ${day}`);
  return row.salt;
}

// Compte une page vue ; renvoie true si c'est un nouveau visiteur du jour.
export async function recordVisit(input: { ip: string; userAgent: string; signedIn: boolean }, now = new Date()): Promise<boolean> {
  if (isBot(input.userAgent)) return false;
  const day = dayOf(now);
  const salt = await saltFor(day);
  const hash = createHash('sha256').update(`${salt}|${input.ip}|${input.userAgent}`).digest('base64url').slice(0, 32);

  const inserted = await db.insert(visitUnique).values({ day, hash }).onConflictDoNothing().returning({ day: visitUnique.day });
  const isNew = inserted.length > 0;
  await db
    .insert(visitDaily)
    .values({ day, visitors: isNew ? 1 : 0, pageviews: 1, signedInVisitors: isNew && input.signedIn ? 1 : 0 })
    .onConflictDoUpdate({
      target: visitDaily.day,
      set: {
        pageviews: sql`${visitDaily.pageviews} + 1`,
        visitors: sql`${visitDaily.visitors} + ${isNew ? 1 : 0}`,
        signedInVisitors: sql`${visitDaily.signedInVisitors} + ${isNew && input.signedIn ? 1 : 0}`,
      },
    });
  return isNew;
}

// Efface les sels et empreintes des jours passés (appelé par le nettoyage périodique).
export async function forgetPastVisitors(now = new Date()): Promise<number> {
  const today = dayOf(now);
  const gone = await db.delete(visitUnique).where(lt(visitUnique.day, today)).returning({ day: visitUnique.day });
  await db.delete(visitSalt).where(lt(visitSalt.day, today));
  return gone.length;
}

// Source de la visite (?src=…) : lettres, chiffres, tirets ; 30 caractères au plus. Sinon ignorée.
export function cleanSource(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,29}$/.test(s) ? s : null;
}

// Le match s'est affiché pendant une visite venue d'un lien suivi (une fois par visite).
export async function recordMatchView(source: string, userAgent: string, now = new Date()): Promise<void> {
  if (isBot(userAgent)) return;
  await db
    .insert(visitSource)
    .values({ day: dayOf(now), source, matchViews: 1 })
    .onConflictDoUpdate({ target: [visitSource.day, visitSource.source], set: { matchViews: sql`${visitSource.matchViews} + 1` } });
}

// Une arrivée par un lien suivi (l'app ne l'envoie qu'une fois par visite).
export async function recordArrival(source: string, userAgent: string, now = new Date()): Promise<void> {
  if (isBot(userAgent)) return;
  await db
    .insert(visitSource)
    .values({ day: dayOf(now), source, arrivals: 1 })
    .onConflictDoUpdate({ target: [visitSource.day, visitSource.source], set: { arrivals: sql`${visitSource.arrivals} + 1` } });
}
