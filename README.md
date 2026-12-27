# FanTravel v2

Réseau social des supporters d'un même club, pensé pour le jour de match et les déplacements.
Reconstruction pas à pas : voir le plan V1 (8 étapes). Ce dépôt en est à l'**étape 6 — Fiche déplacement et hors-ligne**.

## Prérequis

- Node.js 26 (voir `.node-version`)
- Docker Desktop (pour Postgres en local)
- Une clé gratuite Highlightly : <https://highlightly.net> (plan BASIC, 100 requêtes/jour)
- Un identifiant OAuth Google (type « Application Web », URI de redirection
  `http://localhost:3001/api/auth/callback/google`)

## Démarrer

```bash
npm install
cp .env.example .env          # puis complète les clés (Highlightly, Google)
npm run auth:secret           # écrit un BETTER_AUTH_SECRET aléatoire dans .env
npm run storage:setup         # crée le bucket des photos dans Supabase (une fois)
npm run mod:grant -- ton@email.com   # te nomme modérateur vérifié de ton club (en attendant l'étape 8)
npm run db:up                 # Postgres dans Docker
npm run db:generate           # crée la migration à partir du schéma
npm run db:migrate            # applique la migration
npm run import                # importe les 7 coupes continentales (≈ 25 requêtes)
npm run dev                   # API sur :3001, app sur http://localhost:5173
npm test                      # tests unitaires (sans base)
npm run test:integration      # tests d'intégration sur la base fantravel_test (Docker allumé)
npm run test:all              # types + unitaires + intégration
```

Ces commandes sont écrites pour Git Bash. Sous PowerShell, remplace `cp` par `copy`. Docker Desktop doit être **ouvert** avant `npm run db:up`.

**Étape 6 terminée quand :** en mode avion, l'app installée s'ouvre avec la fiche du stade et le salon,
et un message écrit hors réseau part tout seul au retour du réseau.

Tester le hors-ligne (le service worker n'est actif que dans la version compilée) :

```bash
npm run build
npm run preview               # http://localhost:4173, avec l'API qui tourne via `npm run dev:api`
```

**Étape 5 (faite) :** sur deux téléphones du même club, un message du salon apparaît en moins
d'une seconde et la liste des présents se met à jour ; un modérateur publie un rendez-vous et les membres
votent « OK ».

**Étape 4 (faite) :** deux comptes du même club voient les posts l'un de l'autre, réagissent ⚽ et
commentent ; un compte d'un autre club peut lire mais pas écrire.

**Étape 3 (faite) :** un nouvel utilisateur choisit son club, se connecte (ou passe), règle les
notifications et arrive sur « Mon club » en moins d'une minute, en français ou en anglais.

**Étape 2 (faite) :** tu te connectes avec ton vrai compte Google ou par lien magique, ton nom s'affiche en haut,
et il n'existe aucune autre façon de se connecter (`npm test` le vérifie).

**Étape 1 (faite) :** `npm run dev` lance l'app et le serveur, la recherche trouve de vrais clubs
et l'app affiche leur prochain match.

## Organisation

```
server/
  src/
    auth.ts           connexion Better Auth (Google + lien magique)
    services/email.ts envoi d'emails (Resend)
    services/storage.ts photos des posts (Supabase Storage)
    app.ts            app Express (routes, sans listen)
    db/schema.ts      schéma Postgres de la V1 (Drizzle)
    db/client.ts      connexion à la base
    routes/clubs.ts   GET /api/clubs, GET /api/clubs/:id/next-match
    routes/me.ts      /api/me : profil, langue, adhésion au club (connexion requise)
    routes/posts.ts   fil du club : posts, réactions ⚽, commentaires
    routes/matches.ts page match : présence, rendez-vous, votes, messages
    realtime.ts       salons Socket.io (un par match × club, membres seulement)
    routes/matches.ts contient aussi la fiche du stade (lecture libre, modérateurs des deux clubs)
    index.ts          serveur HTTP + Socket.io
  test/               tests unitaires (vitest + supertest, sans base)
  test/integration/   tests d'intégration : vraie base fantravel_test, connexion simulée, temps réel
  scripts/import.ts   import Highlightly → Postgres
  scripts/probe-highlightly.ts  test de couverture de la source
  drizzle/            migrations générées (à versionner)
src/
  App.tsx             onboarding puis onglets ; synchronise le club local avec le compte
  i18n.tsx            textes FR / EN
  components/         Onboarding, ClubPicker, LoginOptions, MainTabs, Feed, MatchRoom, TripTab, MatchCard, ProfileSheet
  lib/offline.ts      « Garder hors-ligne », téléchargement automatique la veille, détection du réseau
public/icon.svg       icône FanTravel (reprise de la V1)
public/sw.js          service worker : app et dernières données disponibles sans réseau
public/manifest.webmanifest   app installable sur le téléphone
```

## Règles du projet

- Une seule base, aucune donnée fictive côté serveur.
- Seul le serveur appelle l'API foot ; l'app ne lit que notre API.
- Tests : unitaires (`npm test`) et d'intégration sur une base dédiée `fantravel_test`, créée, migrée et vidée automatiquement ; la CI GitHub les lance à chaque push.
- Fil du club : lecture libre ; poster, réagir et commenter réservés aux membres du club.
- Page match : salon, présents et rendez-vous réservés aux membres du club (sécurité) ; seul le nombre de présents est public. Rendez-vous proposés par les modérateurs vérifiés.
- Photos : réduites sur le téléphone (1600 px, WebP/JPEG, sans EXIF), vérifiées par le serveur, stockées dans Supabase.
- Connexion : Google ou lien magique par email ; jamais de mot de passe ni de connexion simulée.
- Source foot : Highlightly (API-Football écartée : son plan gratuit s'arrête à la saison 2024).

## Licence

Code publié sous la licence [PolyForm Noncommercial 1.0.0](LICENSE.md) : lecture, étude et réutilisation
autorisées à des fins **non commerciales** uniquement. Pour un autre usage : contact@fantravel.app.
Le nom FanTravel et son logo ne sont pas couverts par cette licence.
Pour contribuer : [CONTRIBUTING.md](CONTRIBUTING.md).
