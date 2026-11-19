# Mise en ligne (bêta)

- **App + API + temps réel** : un service web Render (`render.yaml`), offre gratuite.
- **Base Postgres** : Supabase (le même projet que les photos), offre gratuite.
- **Calendrier et scores** : GitHub Actions lance l'import Highlightly chaque jour (`.github/workflows/import.yml`).

Les migrations s'appliquent toutes seules à chaque démarrage (`npm start`).

## Limites de l'offre gratuite

- Render endort le service après 15 min sans visite ; le réveil prend jusqu'à une minute.
  Pendant le sommeil, les rappels « rendez-vous dans 1 h » ne partent pas.
  → Pour les vrais jours de match, passer le service en **Starter** (7 $/mois, jamais endormi).
- Supabase met en pause un projet sans activité pendant 7 jours. L'import quotidien suffit à l'éviter.
- Pas de sauvegarde automatique de la base sur l'offre gratuite de Supabase.

## 1. Supabase : l'adresse de la base

Tableau de bord Supabase → bouton **Connect** → **Session pooler** → copier l'adresse
(`postgresql://postgres.<projet>:[YOUR-PASSWORD]@aws-…pooler.supabase.com:5432/postgres`)
et remplacer `[YOUR-PASSWORD]` par le mot de passe de la base
(Project Settings → Database → Reset database password si besoin).

## 2. GitHub : les secrets de l'import

Dépôt → Settings → Secrets and variables → Actions → New repository secret :
- `PROD_DATABASE_URL` : l'adresse Supabase ci-dessus ;
- `HIGHLIGHTLY_API_KEY` : la même clé que dans `.env`.

## 3. Render : le service

1. render.com → New → **Blueprint** → autoriser l'accès au dépôt `fantravel-v2` → Apply.
2. Remplir les variables demandées : `DATABASE_URL` = l'adresse Supabase, les autres = les valeurs de `.env`.
   Ne pas remplir `BETTER_AUTH_URL` ni `APP_URL` : l'adresse Render est utilisée automatiquement.
3. Attendre le premier déploiement, noter l'adresse (`https://fantravel.app`).

## 4. Google : autoriser l'adresse en ligne

console.cloud.google.com → API et services → Identifiants → client OAuth de FanTravel :
- Origines JavaScript autorisées : `https://fantravel.app`
- URI de redirection autorisés : `https://fantravel.app/api/auth/callback/google`

## 5. Premier import

GitHub → Actions → « Import des matchs » → Run workflow.

## Domaine et emails

- `fantravel.app` (OVH) : A `@` → `216.24.57.1`, CNAME `www` → `fantravel.onrender.com` (Render, HTTPS automatique).
  L'ancienne adresse `fantravel.onrender.com` redirige vers `https://fantravel.app` (`CANONICAL_URL`).
- Envoi (Resend, région Irlande, suivi des clics désactivé) : `EMAIL_FROM=FanTravel <connexion@fantravel.app>`.
  Enregistrements DNS : `resend._domainkey` (TXT, DKIM), `send` et `rsend` (CNAME), `_dmarc` (TXT).
- Réception : redirection OVH gratuite `contact@fantravel.app` → boîte personnelle (adresse des pages légales).
