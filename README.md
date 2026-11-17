# FanTravel v2

Réseau social des supporters d'un même club, pensé pour le jour de match et les déplacements.
Reconstruction pas à pas : voir le plan V1 (8 étapes). Ce dépôt en est à l'**étape 1 — Socle**.

## Prérequis

- Node.js 22 (voir `.node-version`)
- Docker Desktop (pour Postgres en local)
- Une clé gratuite Highlightly : <https://highlightly.net> (plan BASIC, 100 requêtes/jour)

## Démarrer

```bash
npm install
cp .env.example .env          # puis colle ta clé HIGHLIGHTLY_API_KEY
npm run db:up                 # Postgres dans Docker
npm run db:generate           # crée la migration à partir du schéma
npm run db:migrate            # applique la migration
npm run import                # importe les 7 coupes continentales (≈ 25 requêtes)
npm run dev                   # API sur :3001, app sur http://localhost:5173
```

Ces commandes sont écrites pour Git Bash. Sous PowerShell, remplace `cp` par `copy`. Docker Desktop doit être **ouvert** avant `npm run db:up`.

**Étape 1 terminée quand :** `npm run dev` lance l'app et le serveur, la recherche trouve de vrais clubs
et l'app affiche leur prochain match.

## Organisation

```
server/
  src/
    db/schema.ts      schéma Postgres de la V1 (Drizzle)
    db/client.ts      connexion à la base
    routes/clubs.ts   GET /api/clubs, GET /api/clubs/:id/next-match
    index.ts          serveur Express + Socket.io
  scripts/import.ts   import Highlightly → Postgres
  scripts/probe-highlightly.ts  test de couverture de la source
  drizzle/            migrations générées (à versionner)
src/                  app React (écran provisoire de l'étape 1)
```

## Règles du projet

- Une seule base, aucune donnée fictive côté serveur.
- Seul le serveur appelle l'API foot ; l'app ne lit que notre API.
- Un test automatisé par parcours critique, ajouté à partir de l'étape 2.
- Source foot : Highlightly (API-Football écartée : son plan gratuit s'arrête à la saison 2024).
