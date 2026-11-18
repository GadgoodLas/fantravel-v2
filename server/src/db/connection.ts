// Réglages de connexion Postgres, partagés par le serveur, les migrations et les scripts.
// - En local (Docker) : pas de TLS.
// - En ligne (Supabase) : TLS obligatoire. Le certificat de Supabase est signé par sa propre autorité :
//   si DATABASE_CA_CERT (le certificat téléchargé depuis Supabase, en PEM) est fourni, il est vérifié ;
//   sinon la connexion reste chiffrée sans vérifier l'autorité.
import type { PoolConfig } from 'pg';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'db', 'postgres']);

export function poolConfig(url = process.env.DATABASE_URL): PoolConfig {
  if (!url) throw new Error('DATABASE_URL manquant : copie .env.example en .env');
  const parsed = new URL(url);
  const local = LOCAL_HOSTS.has(parsed.hostname);
  // On gère TLS nous-mêmes : sslmode dans l'URL changerait ces réglages.
  parsed.searchParams.delete('sslmode');
  const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, '\n').trim();
  return {
    connectionString: parsed.toString(),
    ssl: local ? undefined : ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false },
    // Le pooler gratuit de Supabase limite les connexions : on en garde peu.
    max: Number(process.env.DATABASE_POOL_MAX ?? (local ? 10 : 5)),
  };
}
