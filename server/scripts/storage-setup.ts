// Crée les buckets de Supabase Storage (une fois par projet Supabase) :
// - les photos du fil (public) ;
// - les justificatifs des modérateurs (privé).
//
//   npm run storage:setup
import 'dotenv/config';
import { BUCKET, ensureBucket, PROOF_BUCKET } from '../src/services/storage';

async function main() {
  const photos = await ensureBucket(BUCKET, true);
  console.log(photos === 'created' ? `✔ Bucket « ${BUCKET} » créé (public, 2 Mo max, JPEG/WebP).` : `✔ Bucket « ${BUCKET} » déjà présent.`);
  const proofs = await ensureBucket(PROOF_BUCKET, false);
  console.log(proofs === 'created' ? `✔ Bucket « ${PROOF_BUCKET} » créé (privé).` : `✔ Bucket « ${PROOF_BUCKET} » déjà présent.`);
}

main().catch((err: Error) => {
  console.error(`✖ ${err.message}`);
  process.exit(1);
});
