// Administrateurs de FanTravel : emails listés dans ADMIN_EMAILS (séparés par des virgules).
// Un administrateur est aussi modérateur de tous les clubs (voir membershipOf).
import { eq } from 'drizzle-orm';
import { db } from '../db/client';
import { user } from '../db/schema';

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const admins = (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return admins.includes(email.trim().toLowerCase());
}

// Petit cache (1 minute) : la question revient à chaque action de modération.
const cache = new Map<string, { admin: boolean; at: number }>();
const TTL_MS = 60_000;

export async function isAdminUser(userId: string): Promise<boolean> {
  if (!process.env.ADMIN_EMAILS?.trim()) return false;
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.admin;
  const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId)).limit(1);
  const admin = isAdminEmail(row?.email);
  cache.set(userId, { admin, at: Date.now() });
  return admin;
}

// Pour les tests.
export function resetAdminCache(): void {
  cache.clear();
}
