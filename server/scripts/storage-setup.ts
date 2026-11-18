// Crée le bucket des photos dans Supabase Storage (une fois par projet Supabase).
//
//   npm run storage:setup
import 'dotenv/config';
import { BUCKET, ensureBucket } from '../src/services/storage';

ensureBucket()
  .then((result) => {
    console.log(result === 'created' ? `✔ Bucket « ${BUCKET} » créé (public, 2 Mo max, JPEG/WebP).` : `✔ Bucket « ${BUCKET} » déjà présent.`);
  })
  .catch((err: Error) => {
    console.error(`✖ ${err.message}`);
    process.exit(1);
  });
