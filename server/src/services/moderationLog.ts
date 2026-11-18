// Journal des actions de modération. Ne bloque jamais l'action elle-même.
import { db } from '../db/client';
import { moderationLog } from '../db/schema';

type Action = (typeof moderationLog.$inferInsert)['action'];

export async function logModeration(entry: {
  clubId: string;
  actorId: string | null;
  action: Action;
  targetType?: string;
  targetId?: string;
  details?: string | null;
}): Promise<void> {
  try {
    await db.insert(moderationLog).values({ ...entry, details: entry.details?.slice(0, 200) ?? null });
  } catch (err) {
    console.error('Journal de modération :', err);
  }
}
