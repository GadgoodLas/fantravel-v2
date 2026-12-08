// Génère les clés VAPID des notifications et les écrit dans .env (Git Bash, PowerShell ou autre).
//
//   npm run push:keys -- ton@email.com
//
// L'email sert de contact pour les services de notification des navigateurs (Google, Mozilla, Apple).
// Si des clés existent déjà, elles sont gardées : en changer désabonnerait tous les appareils.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as webpush from 'web-push';

const path = '.env';
if (!existsSync(path)) {
  console.error('Aucun .env ici : lance la commande depuis le dossier fantravel-v2.');
  process.exit(1);
}

const raw = readFileSync(path);
const bytes = raw.filter((b, i) => b !== 0x00 && !(b === 0xff && raw[i + 1] === 0xfe) && !(b === 0xfe && raw[i - 1] === 0xff));
const lines = Buffer.from(bytes).toString('utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');

const has = (name) => lines.some((l) => new RegExp(`^${name}=\\S`).test(l.trim()));
if (has('VAPID_PUBLIC_KEY') && has('VAPID_PRIVATE_KEY') && !process.argv.includes('--force')) {
  console.log('Clés VAPID déjà présentes dans .env : rien à faire (--force pour les remplacer).');
  process.exit(0);
}

const email = process.argv.slice(2).find((a) => a.includes('@'));
const { publicKey, privateKey } = webpush.generateVAPIDKeys();
const kept = lines.filter((l) => !/^VAPID_(PUBLIC_KEY|PRIVATE_KEY|SUBJECT)=/.test(l.trim()));
while (kept.length > 0 && kept[kept.length - 1].trim() === '') kept.pop();
kept.push(
  '',
  '# Notifications (Web Push) — générées par npm run push:keys',
  `VAPID_PUBLIC_KEY=${publicKey}`,
  `VAPID_PRIVATE_KEY=${privateKey}`,
  `VAPID_SUBJECT=mailto:${email ?? 'contact@fantravel.app'}`,
  '',
);
writeFileSync(path, kept.join('\n'), 'utf8');
console.log('Clés VAPID écrites dans .env (la clé privée n\'est pas affichée).');
