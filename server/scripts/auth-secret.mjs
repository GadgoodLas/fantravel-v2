// Écrit un BETTER_AUTH_SECRET aléatoire dans .env (Git Bash, PowerShell ou autre).
//
//   npm run auth:secret
//
// Remplace une éventuelle ligne BETTER_AUTH_SECRET existante (vide ou non) et
// répare un .env abîmé par un `>>` PowerShell (texte UTF-16 mélangé à de l'UTF-8).
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const path = '.env';
if (!existsSync(path)) {
  console.error('Aucun .env ici : lance la commande depuis le dossier fantravel-v2 (après avoir copié .env.example).');
  process.exit(1);
}

const raw = readFileSync(path);
// Retire les octets nuls et les marques d'encodage laissés par PowerShell.
const bytes = raw.filter((b, i) => b !== 0x00 && !(b === 0xff && raw[i + 1] === 0xfe) && !(b === 0xfe && raw[i - 1] === 0xff));
const text = Buffer.from(bytes)
  .toString('utf8')
  .replace(/^﻿/, '')
  .replace(/\r\n?/g, '\n')
  // Un `>>` sans retour à la ligne colle « BETTER_AUTH_SECRET=… » au bout de la
  // ligne précédente (ex. GOOGLE_CLIENT_SECRET) : on le remet sur sa propre ligne.
  .replace(/([^\n])BETTER_AUTH_SECRET=/g, '$1\nBETTER_AUTH_SECRET=');

const lines = text
  .split('\n')
  .filter((line) => !line.trim().startsWith('BETTER_AUTH_SECRET'));
while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();

const secret = randomBytes(32).toString('base64');
lines.push(`BETTER_AUTH_SECRET=${secret}`, '');
writeFileSync(path, lines.join('\n'), 'utf8');

console.log('BETTER_AUTH_SECRET écrit dans .env (le secret n\'est pas affiché).');
