// Stockage des photos dans Supabase Storage, via son API REST (pas de SDK).
// Bucket public : le fil se lit sans compte, ses photos aussi.
// Seul le serveur écrit, avec la clé secrète (jamais envoyée à l'app).

export const BUCKET = process.env.SUPABASE_BUCKET?.trim() || 'post-images';
// Justificatifs des modérateurs (photo de l'abonnement) : bucket PRIVÉ, lu seulement via un lien signé
// de courte durée par l'administrateur, et supprimé dès la décision.
export const PROOF_BUCKET = process.env.SUPABASE_PROOF_BUCKET?.trim() || 'verification-proofs';
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/webp': 'webp' } as const;
export type ImageType = keyof typeof IMAGE_TYPES;

function config() {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  // Nouveau nom (clé secrète sb_secret_…) ou ancien (service_role).
  const key = (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  return url && key ? { url, key } : null;
}

export function isStorageConfigured(): boolean {
  const c = config();
  // Une clé publishable ne peut pas écrire : on la considère comme absente.
  return Boolean(c && !c.key.startsWith('sb_publishable_'));
}

// Les nouvelles clés (sb_…) ne sont pas des JWT : en-tête `apikey` seulement.
// Les anciennes (service_role, un JWT) passent aussi en `Authorization: Bearer`.
export function authHeaders(key: string): Record<string, string> {
  return key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
}

// Type réel du fichier d'après ses premiers octets (on ne croit pas l'en-tête du client).
export function sniffImageType(bytes: Uint8Array): ImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

// Chemin attendu : <clubId>/<userId>/<uuid>.<jpg|webp> — l'auteur ne peut citer que ses propres envois.
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export function isOwnImagePath(path: unknown, clubId: string, userId: string): path is string {
  if (typeof path !== 'string') return false;
  const escapedUser = userId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${clubId}/${escapedUser}/${UUID}\\.(jpg|webp)$`, 'i').test(path);
}

export function publicImageUrl(path: string): string {
  const c = config();
  if (!c) throw new Error('Supabase Storage non configuré.');
  return `${c.url}/storage/v1/object/public/${BUCKET}/${path}`;
}

export async function uploadImage(path: string, bytes: Uint8Array, contentType: ImageType, bucket = BUCKET): Promise<void> {
  const c = config();
  if (!c) throw new Error('Supabase Storage non configuré.');
  const res = await fetch(`${c.url}/storage/v1/object/${bucket}/${path}`, {
    method: 'POST',
    headers: { ...authHeaders(c.key), 'Content-Type': contentType, 'Cache-Control': 'max-age=31536000', 'x-upsert': 'false' },
    // Copie dans un ArrayBuffer propre : c'est ce que fetch accepte comme corps binaire.
    body: new Blob([new Uint8Array(bytes)], { type: contentType }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Supabase a refusé la photo (HTTP ${res.status}) : ${detail.slice(0, 300)}`);
  }
}

// Lien de lecture temporaire vers un fichier d'un bucket privé.
export async function signedUrl(bucket: string, path: string, expiresInSeconds = 600): Promise<string> {
  const c = config();
  if (!c) throw new Error('Supabase Storage non configuré.');
  const res = await fetch(`${c.url}/storage/v1/object/sign/${bucket}/${path}`, {
    method: 'POST',
    headers: { ...authHeaders(c.key), 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: expiresInSeconds }),
  });
  if (!res.ok) throw new Error(`Lien signé refusé (HTTP ${res.status}).`);
  const { signedURL } = (await res.json()) as { signedURL: string };
  return `${c.url}/storage/v1${signedURL}`;
}

// Supprime des fichiers (sans erreur s'ils n'existent déjà plus).
export async function removeObjects(bucket: string, paths: string[]): Promise<void> {
  const c = config();
  if (!c || paths.length === 0) return;
  const res = await fetch(`${c.url}/storage/v1/object/${bucket}`, {
    method: 'DELETE',
    headers: { ...authHeaders(c.key), 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: paths }),
  });
  if (!res.ok) throw new Error(`Suppression refusée (HTTP ${res.status}).`);
}

// Crée un bucket s'il n'existe pas (script `npm run storage:setup`).
export async function ensureBucket(id = BUCKET, isPublic = true): Promise<'created' | 'exists'> {
  const c = config();
  if (!c) throw new Error('SUPABASE_URL et SUPABASE_SECRET_KEY (ou SUPABASE_SERVICE_ROLE_KEY) sont requis.');
  const headers = { ...authHeaders(c.key), 'Content-Type': 'application/json' };

  const existing = await fetch(`${c.url}/storage/v1/bucket/${id}`, { headers });
  if (existing.ok) return 'exists';

  const res = await fetch(`${c.url}/storage/v1/bucket`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      id,
      name: id,
      public: isPublic,
      file_size_limit: MAX_IMAGE_BYTES,
      allowed_mime_types: Object.keys(IMAGE_TYPES),
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Création du bucket refusée (HTTP ${res.status}) : ${detail.slice(0, 300)}`);
  }
  return 'created';
}
