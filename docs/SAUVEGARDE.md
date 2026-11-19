# Sauvegarde et restauration de la base

Chaque nuit, GitHub Actions (`.github/workflows/backup.yml`) copie la base de production,
la compresse, la **chiffre** avec la phrase secrète `BACKUP_PASSPHRASE`, vérifie qu'elle se relit,
puis la garde **30 jours** (onglet Actions → « Sauvegarde de la base » → une exécution → Artifacts).

GitHub envoie un email si une sauvegarde échoue.

## La phrase secrète

- Elle est dans les secrets du dépôt **et** dans ton gestionnaire de mots de passe.
- Sans elle, aucune sauvegarde ne peut être relue. Si elle est perdue : en créer une nouvelle ;
  les sauvegardes suivantes utiliseront la nouvelle, les anciennes deviennent inutilisables.

## Lancer une sauvegarde à la main

GitHub → Actions → « Sauvegarde de la base » → Run workflow.

## Restaurer

1. Télécharger l'artifact voulu (un .zip contenant `fantravel-AAAA-MM-JJ.sql.gz.gpg`), le dézipper.
2. Déchiffrer et vérifier le contenu :
   ```
   gpg -d fantravel-AAAA-MM-JJ.sql.gz.gpg | gunzip > fantravel.sql
   ```
3. Restaurer **dans une base vide** (par exemple un nouveau projet Supabase, ou la base locale Docker) :
   ```
   psql "postgresql://…/postgres" -f fantravel.sql
   ```
4. Mettre la nouvelle adresse dans `DATABASE_URL` (Render) et `PROD_DATABASE_URL` (GitHub).

Pour s'entraîner sans risque, restaurer dans la base locale :
```
docker compose exec -T db psql -U fantravel -c "create database restauration"
gpg -d fantravel-AAAA-MM-JJ.sql.gz.gpg | gunzip | docker compose exec -T db psql -U fantravel -d restauration
```
