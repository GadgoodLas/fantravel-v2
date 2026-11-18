// Connexion simulée, utilisée UNIQUEMENT par les tests d'intégration (voir setup.ts) :
// l'en-tête `x-test-user` désigne l'utilisateur. Le code de l'app n'en sait rien.
import { eq } from 'drizzle-orm';
import { db } from '../../src/db/client';
import { user } from '../../src/db/schema';

export const TEST_USER_HEADER = 'x-test-user';

export async function testGetSession({ headers }: { headers: Headers }) {
  const id = headers.get(TEST_USER_HEADER);
  if (!id) return null;
  const [u] = await db.select().from(user).where(eq(user.id, id)).limit(1);
  if (!u) return null;
  const now = new Date();
  return {
    user: u,
    session: {
      id: `session-${id}`,
      userId: id,
      token: `token-${id}`,
      expiresAt: new Date(now.getTime() + 3_600_000),
      createdAt: now,
      updatedAt: now,
      ipAddress: null,
      userAgent: null,
    },
  };
}
