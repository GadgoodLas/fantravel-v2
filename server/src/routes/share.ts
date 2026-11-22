// Liens à partager : /m/:matchId (un déplacement) et /c/:clubId (rejoindre un club).
// Ils renvoient l'app, avec un titre, une description et une image propres au lien, pour un bel
// aperçu dans WhatsApp, Facebook, X… L'app lit ensuite le lien et ouvre le bon club / le bon onglet.
import { campaignClub } from '../campaigns';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Router } from 'express';
import { alias } from 'drizzle-orm/pg-core';
import { eq } from 'drizzle-orm';
import { db } from '../db/client';
import { club, match } from '../db/schema';
import { appURL } from '../auth';
import { isUuid } from '../utils/ids';
import { stadiumForMatch } from './matches';

const DEFAULT_TITLE = 'FanTravel';
const DEFAULT_DESCRIPTION = 'Les supporters de ton club, le jour du match : point de rendez-vous, infos stade et salon du match.';

const escapeAttr = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

let shellCache: string | null = null;
function shell(dist: string): string {
  if (!shellCache || process.env.NODE_ENV !== 'production') shellCache = readFileSync(resolve(dist, 'index.html'), 'utf8');
  return shellCache;
}

export interface PageMeta {
  title: string;
  description: string;
  url: string;
}

// La page de l'app avec les balises d'aperçu (Open Graph, Twitter) du lien.
export function renderShell(dist: string, meta: PageMeta): string {
  const origin = new URL(appURL).origin;
  const tags = [
    `<meta name="description" content="${escapeAttr(meta.description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="FanTravel" />`,
    `<meta property="og:title" content="${escapeAttr(meta.title)}" />`,
    `<meta property="og:description" content="${escapeAttr(meta.description)}" />`,
    `<meta property="og:url" content="${escapeAttr(meta.url)}" />`,
    `<meta property="og:image" content="${origin}/og.png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join('\n    ');
  return shell(dist).replace(/<title>[^<]*<\/title>/, `<title>${escapeAttr(meta.title)}</title>\n    ${tags}`);
}

export function defaultMeta(path = '/'): PageMeta {
  return { title: DEFAULT_TITLE, description: DEFAULT_DESCRIPTION, url: new URL(path, appURL).toString() };
}

const homeClub = alias(club, 'home_club');
const awayClub = alias(club, 'away_club');

export async function matchMeta(matchId: string, clubId: string | null): Promise<PageMeta | null> {
  if (!isUuid(matchId)) return null;
  const [m] = await db
    .select({ id: match.id, kickoffAt: match.kickoffAt, homeId: homeClub.id, home: homeClub.name, awayId: awayClub.id, away: awayClub.name })
    .from(match)
    .innerJoin(homeClub, eq(match.homeClubId, homeClub.id))
    .innerJoin(awayClub, eq(match.awayClubId, awayClub.id))
    .where(eq(match.id, matchId))
    .limit(1);
  if (!m) return null;
  const info = await stadiumForMatch(m.id);
  const s = info?.stadium ?? null;
  const date = m.kickoffAt.toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
  const forAway = clubId === m.awayId;
  const title = forAway && s?.city ? `Déplacement à ${s.city} : ${m.home} – ${m.away}` : `${m.home} – ${m.away}`;
  const details = [
    `${date}${s ? ` · ${s.name}${s.city ? `, ${s.city}` : ''}` : ''}.`,
    s?.awayGate ? `Porte visiteurs : ${s.awayGate}.` : null,
    'Point de rendez-vous des supporters, infos stade et salon du match sur FanTravel.',
  ].filter(Boolean);
  const url = new URL(`/m/${m.id}`, appURL);
  if (clubId && (clubId === m.homeId || clubId === m.awayId)) url.searchParams.set('c', clubId);
  return { title, description: details.join(' '), url: url.toString() };
}

export async function clubMeta(clubId: string): Promise<PageMeta | null> {
  if (!isUuid(clubId)) return null;
  const [c] = await db.select({ id: club.id, name: club.name }).from(club).where(eq(club.id, clubId)).limit(1);
  if (!c) return null;
  return {
    title: `Rejoins les supporters de ${c.name} sur FanTravel`,
    description: `Les déplacements de ${c.name} entre supporters : point de rendez-vous, infos stade, salon du match. Gratuit.`,
    url: new URL(`/c/${c.id}`, appURL).toString(),
  };
}

// Pages servies par l'app compilée (montées seulement quand le serveur sert dist/).
export function shareRouter(dist: string): Router {
  const router = Router();
  const send = (res: import('express').Response, meta: PageMeta) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(renderShell(dist, meta));
  };
  // Lien de campagne (fantravel.app/?src=ca) : direction le club concerné, onglet Match.
  router.get('/', (req, res, next) => {
    const clubId = campaignClub(req.query.src);
    if (!clubId) return next();
    res.redirect(302, `/c/${clubId}?src=${encodeURIComponent(String(req.query.src))}&tab=match`);
  });
  router.get('/m/:matchId', async (req, res, next) => {
    try {
      const clubId = typeof req.query.c === 'string' && isUuid(req.query.c) ? req.query.c : null;
      send(res, (await matchMeta(req.params.matchId, clubId)) ?? defaultMeta());
    } catch (err) {
      next(err);
    }
  });
  router.get('/c/:clubId', async (req, res, next) => {
    try {
      send(res, (await clubMeta(req.params.clubId)) ?? defaultMeta());
    } catch (err) {
      next(err);
    }
  });
  return router;
}
