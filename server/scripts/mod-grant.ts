// Nomme (ou retire) un modérateur vérifié, en attendant l'écran de vérification (étape 8).
//
//   npm run mod:grant -- ton@email.com            → modérateur de son club jusqu'au 31 juillet
//   npm run mod:grant -- ton@email.com --revoke   → redevient simple supporter
import 'dotenv/config';
import { eq } from 'drizzle-orm';
import { db, pool } from '../src/db/client';
import { club, clubMember, user } from '../src/db/schema';

// Fin de saison : 31 juillet qui suit (les coupes 2026-27 se terminent avant).
function endOfSeason(now = new Date()): Date {
  const year = now.getUTCMonth() >= 7 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
  return new Date(Date.UTC(year, 6, 31, 23, 59, 59));
}

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  const revoke = process.argv.includes('--revoke');
  if (!email || email.startsWith('--')) {
    console.error('Usage : npm run mod:grant -- ton@email.com [--revoke]');
    process.exit(1);
  }

  const [u] = await db.select({ id: user.id, name: user.name }).from(user).where(eq(user.email, email)).limit(1);
  if (!u) throw new Error(`Aucun compte avec l'email ${email}. Connecte-toi d'abord une fois dans l'app.`);

  const memberships = await db
    .select({ clubId: clubMember.clubId, clubName: club.name })
    .from(clubMember)
    .innerJoin(club, eq(clubMember.clubId, club.id))
    .where(eq(clubMember.userId, u.id));
  if (memberships.length === 0) throw new Error("Ce compte n'a encore rejoint aucun club dans l'app.");

  const until = endOfSeason();
  await db
    .update(clubMember)
    .set(
      revoke
        ? { role: 'fan', verifiedUntil: null, verificationMethod: null }
        : { role: 'moderator', verifiedUntil: until, verificationMethod: 'proof' },
    )
    .where(eq(clubMember.userId, u.id));

  for (const m of memberships) {
    console.log(
      revoke
        ? `✔ ${u.name || email} n'est plus modérateur de ${m.clubName}.`
        : `✔ ${u.name || email} est modérateur vérifié de ${m.clubName} jusqu'au ${until.toLocaleDateString('fr-FR')}.`,
    );
  }
}

main()
  .catch((err: Error) => {
    console.error(`✖ ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
