# Plan de travail par slices (F1 à F6)

Source : document « FanTravel — Plan features + promotion », onglet Plan technique.
Plan établi le 2 décembre 2026 sur le code d'`origin/main` (85c25a1).

**Une slice = une mise en ligne autonome** de 1 à 2 jours (S0 exceptée : préparation), visible par un supporter et mesurable.
On finit une slice avant d'ouvrir la suivante ; on relit l'ordre chaque dimanche.

| Slice | Feature | Ce que le supporter obtient | Dépend de | Taille |
|---|---|---|---|---|
| S0 | — | (Préparation : dépôt à jour, chiffres de départ) | — | 0,5 j |
| S1 | F1 | Le lien d'une campagne ouvre le match tout de suite | S0 | 1 j |
| S2 | F1 | « J'y vais » avec un prénom, sans compte | S1 | 2 j |
| S3 | F1 | Son « J'y vais » le suit quand il crée son compte | S2 | 1 j |
| S4 | F2 | « 23 supporters y vont » visible sans compte | S2 | 1 j |
| S5 | F2 | Ce nombre dans l'aperçu du lien partagé | S4 | 1 j |
| S6 | F3 | Inviter ses amis sur WhatsApp | S2 | 1 j |
| S7 | F4 | Installer l'app après « J'y vais » | S3 | 1,5 j |
| S8 | F5 | Annoncer sa ville de départ, voir les autres | S3 | 2 j |
| S9 | F5 | Rejoindre un trajet et s'organiser | S8 | 2 j |
| S10 | F6 | Poster ses photos après le match | — | 2 j |
| S11 | F6 | Revoir l'ambiance au déplacement suivant | S10 | 1 j |

Total : environ 16 jours. Au rythme d'une slice par semaine : 11 semaines après S0.
Pour livrer F1 plus vite, S1 et S2 peuvent partir la même semaine.

## Terminé, pour toute slice

- Textes dans les 5 langues (`src/i18n.tsx`, plus les textes serveur), arabe vérifié de droite à gauche.
- Tests d'intégration et un parcours Playwright ; CI verte.
- Nouvelle table : migration + snapshot + `_journal.json`, RLS activée, ajout à `TABLES` de `testHooks.ts`.
- Nouvelle donnée personnelle : confidentialité (date comprise), export, suppression de compte et durée de conservation.
- Chiffre lisible dans Admin → Stats, noté le dimanche.

## S0 — Préparation

- Mettre le dépôt local à jour (38 commits de retard ; `package.json` et `package-lock.json` modifiés localement).
- Lancer types, tests unitaires, intégration et e2e : point de départ vert.
- Noter visites, comptes et « J'y vais » par source (ca, celtic, psv).

**Terminé quand** : tout est vert en local et les chiffres de départ sont notés ici.

**État au 2 décembre 2026**

- [x] Dépôt à jour sur `85c25a1`.
- [x] Types, migrations et compilation sans erreur ; 53 tests unitaires, 70 d'intégration, 21 de bout en bout réussis.
- [x] Audit de sécurité : failles graves corrigées (`engine.io` 6.6.13, `socket.io-adapter` 2.5.9, `ws` forcé en 8.23 par `overrides`, à retirer quand `engine.io-client` l'acceptera) ; 4 alertes modérées restent (outils de migration).
- [x] Chiffres par source, relevés le 2 décembre 2026 (30 derniers jours, `ca-test` exclu) :

| Campagne | Sources | Visites | Comptes | « J'y vais » |
|---|---|---|---|---|
| ca | ca-boost 369, ca-fb 11 | 380 | 1 | 1 |
| celtic | celtic-fb 7, celtic-ig 6 | 13 | 0 | 0 |
| psv | psv 3 | 3 | 0 | 0 |
| **Total** | | **396** | **1 (0,25 %)** | **1 (0,25 %)** |

Une visite n'est pas une personne : le même visiteur peut compter plusieurs fois.

## S1 — Arriver directement sur le match (F1)

**En ligne le 2 décembre 2026** (`66a262a`), avec le compteur anonyme « Match vu » par source.

Constat : même avec un lien de campagne, il faut passer « compte » puis « notifications » avant de voir le match.

- `deepLink.ts` : un nouveau venu par `/m/…` ou `/c/…` va directement à l'app (`ft.onboarding = done`).
- Un lien de campagne garde l'onglet Match.
- Les notifications se proposent plus tard : après « J'y vais » pour un connecté, sinon après la création du compte.
- Choix du club sans lien : inchangé.

**Tests** : adapter `e2e/share.spec.ts` et `onboarding.spec.ts`.
**Terminé quand** : le match s'affiche sans aucun clic depuis `?src=ca`.
**Chiffre** : visites → comptes par source (ne doit pas baisser).

## S2 — « J'y vais » sans compte (F1)

**En ligne le 2 décembre 2026** (`d0da617`). Le prénom n'entre pas au journal de modération (gardé 12 mois).
Un invité qui répond ensuite avec son compte, sur le même appareil, n'est compté qu'une fois : S3 complète ce rattachement.

- Table `guest_attendance` : match, club, prénom (2 à 30 caractères), empreinte du jeton, source, date. Pas d'email, pas d'IP.
- Le jeton aléatoire reste sur l'appareil ; seul son hachage est en base. Pas de nouveau cookie.
- API `PUT` et `DELETE /api/matches/:id/guest-attendance` ; limite par IP en mémoire ; refus après le match.
- Le nombre public additionne comptes et invités.
- Attention : `MatchRoom.tsx` calcule aujourd'hui `goingCount = attendees.length`, et le temps réel n'envoie que la liste.
  Réponse et événement passent à `{ attendees, goingCount }`.
- **Règle de sécurité inchangée** : un invité ne voit ni salon, ni présents, ni rendez-vous.
- Les membres voient le prénom avec la mention « invité » ; un modérateur peut retirer un prénom déplacé (journalisé).
- Effacement 30 jours après le match (`retention.ts`).
- Stats : colonne « J'y vais (invités) » par source, sans compter deux fois.

**Terminé quand** : un visiteur neuf dit « J'y vais » en 2 gestes, peut annuler, et retrouve son état au rechargement.
**Chiffre** : visites → « J'y vais ».

## S3 — De l'invité au compte (F1)

**Développée le 2 décembre 2026.** Le code du lien est à usage unique et valable 30 minutes (lien de connexion : 10).
Les lignes rattachées restent sans prénom jusqu'à 30 jours après le match, pour ne pas compter deux fois.

- Après « J'y vais » : « Crée ton compte pour voir le point de rendez-vous et être prévenu ».
- À la connexion : `POST /api/me/claim-guest { jetons }` transforme les présences en `attendance`, dans une transaction, sans doublon.
- L'adhésion au club se fait avant le rattachement (`App.tsx`) ; la présence rattachée garde son club.
- Limite connue : lien magique ouvert dans un autre navigateur = jeton absent. Solution : un code de rattachement
  à usage unique dans l'URL de retour, pas le jeton lui-même.

**Terminé quand** : invité → compte, sans deuxième clic et sans changement du total, y compris depuis Facebook.
**Chiffre** : invités → comptes.

## S4 — « 23 supporters y vont » (F2)

Le nombre est déjà public sous la carte du match, mais discret.

**Développée le 5 décembre 2026** (branche `s4-nombre-supporters`).
`GET /api/clubs/:id/next-match` renvoie `goingCount` (même calcul que le salon : `goingCountOf`), ce qui l'affiche
sur Mon club (bandeau qui ouvre le match), à la connexion (premier lancement et profil) et sur l'onglet Match
au-dessus de « J'y vais ». Le seuil de 3 est appliqué par l'app ; S5 le reprendra côté serveur pour l'aperçu.
Seul à y aller : « Tu fais partie des premiers à y aller ». Vérifié sur un écran de 320 × 568 (e2e `going.spec.ts`).

- Le mettre en valeur au-dessus du bouton « J'y vais », et sur l'onglet Mon club et l'écran de connexion.
- Moins de 3 : pas de nombre, mais « Sois parmi les premiers ». Aucun chiffre gonflé.
- Pluriels corrects dans les 5 langues (l'arabe a 6 formes : `Intl.PluralRules`).

**Terminé quand** : le nombre se voit sans compte et sans défiler sur un petit téléphone.
**Chiffre** : visites → comptes.

## S5 — Le nombre dans l'aperçu du lien (F2)

**Développée le 8 décembre 2026.** Seuil et pluriels partagés par l'app et le serveur (`src/lib/going.ts`).
Le nombre ouvre la description (les aperçus la coupent) ; sous 3, « Sois parmi les premiers à dire « J'y vais » ».
Pas de nombre sans club (les deux camps ne s'additionnent pas) ni une fois le match passé.
`og:url` garde désormais la langue (`hl`) : Facebook relit cette adresse et repassait l'aperçu en français.
Reste à faire après la mise en ligne : vérifier sur WhatsApp et dans le débogueur de partage de Facebook.

- `share.ts` : ajouter le nombre à la description de `/m/…` (même seuil que S4), par club, en 5 langues.
- `/c/…?tab=match` (liens de campagne) : aperçu du prochain match au lieu du texte générique du club.
- Le nombre va dans le texte, pas dans l'image. WhatsApp et Facebook gardent l'aperçu en cache : il peut dater.

**Terminé quand** : test sur le HTML et vérification réelle sur WhatsApp et Facebook.
**Chiffre** : visites venues de `src=partage` et `src=invite`.

## Fiche du déplacement (hors numérotation, après S5)

- `match_trip` : infos de CE match pour les visiteurs (autorisé ou non, billets, entrée, transport), source officielle obligatoire.
  Modifiable par les modérateurs vérifiés du club visiteur seulement. L'entrée et l'horaire priment sur la fiche du stade.
- `match_follow` : « Préviens-moi ». Notification, sinon email (50 par jour au plus, pour garder des envois aux liens de connexion).
- `/deplacement/<match>?hl=` : page publique sans JavaScript pour Google, listée dans `/sitemap.xml` dès qu'une fiche existe.

**Chiffre** : visites de source `google` et `alerte`, comptes créés depuis « Préviens-moi ».

## S6 — Inviter sur WhatsApp (F3)

- Bouton après « J'y vais » (invité ou connecté) : `https://wa.me/?text=…`, message prêt (match, date, lien).
- Lien `/m/<match>?c=<club>&src=invite&hl=<langue>` ; `partage` et `invitation` restent distincts.
- Le bouton de partage du téléphone reste pour les autres applications.

**Terminé quand** : l'ami arrive sur le bon match et l'arrivée est comptée sous `invite`.
**Chiffre** : visites `src=invite`.

## S7 — Ajouter à l'écran d'accueil (F4)

- Icônes PNG 180, 192, 512 et maskable : `manifest.webmanifest` n'a qu'un SVG.
- Android : `beforeinstallprompt` gardé, proposé seulement après « J'y vais ». iPhone : mode d'emploi illustré.
- Navigateur Facebook/Instagram : proposer d'abord d'ouvrir le vrai navigateur.
- Sur iPhone, l'app installée ne partage pas le stockage de Safari : un invité y perdrait son « J'y vais ».
  Proposer donc le compte avant l'installation (d'où la dépendance à S3).
- Refus mémorisé 14 jours ; compteur anonyme journalier (`appinstalled`, ou premier lancement en mode installé sur iPhone).

**Terminé quand** : installation vérifiée sur un Android et un iPhone réels.
**Chiffre** : installations.

## S8 — Ville de départ (F5)

- Tables `trip` et `trip_member` : match, club, auteur, ville, moyen (voiture, train, avion, car), départ, places, note.
- Onglet Déplacement : trajets regroupés par ville ; créer, modifier, supprimer.
- Détails réservés aux membres du club ; nombre de trajets par ville public.
- Modération dès cette slice : signaler, retirer, lecture seule respectée, limite d'envoi.

**Terminé quand** : deux membres voient leurs trajets ; un adverse ou un invité n'a pas les détails.
**Chiffre** : trajets créés.

## S9 — Rejoindre un trajet (F5)

- Rejoindre et quitter, places respectées sous accès simultanés (transaction).
- Notification à l'auteur ; aux passagers si le trajet change ou est annulé.
- Coordination dans un fil par trajet, sans numéro de téléphone affiché. FanTravel ne gère aucun paiement.
- Conditions d'utilisation : mise en relation seulement ; conseils de prudence.

**Terminé quand** : la dernière place ne peut pas être prise deux fois.
**Chiffre** : trajets avec au moins 2 supporters.

## S10 — Photos après le match (F6)

- `post.match_id` facultatif : on réutilise photos, signalements et modération du fil.
- Écran du dernier match, car l'app n'affiche que le prochain ; invitation à poster aux présents, dès le lendemain matin.
- L'export et la suppression de compte doivent couvrir ces posts.

**Terminé quand** : un présent poste une photo rattachée au match, et elle peut être signalée et retirée.
**Chiffre** : photos postées.

## S11 — L'ambiance au déplacement suivant (F6)

- Onglet Déplacement : « Le dernier déplacement », et les photos du même stade s'il y en a.
- Lien de partage de l'album avec aperçu. Réutilisation en promotion seulement avec l'accord de l'auteur.

**Terminé quand** : l'album apparaît au match suivant et disparaît si la photo est retirée.
**Chiffre** : ouvertures de l'album, puis « J'y vais » au match suivant.

## Choix retenus par défaut (à corriger si besoin)

1. Prénom d'un invité : visible des membres du club seulement, avec « invité ».
2. Invités comptés dans le nombre public ; nombre masqué sous 3.
3. Trajets : compte obligatoire.

## Hors plan

Applications stores, plusieurs clubs, revenus : à revoir vers 100 supporters actifs.
Les campagnes restent dans l'onglet Plan marketing ; pour chaque nouveau match ciblé, mettre à jour `server/src/campaigns.ts`.
