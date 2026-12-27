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

// Langue de l'aperçu (?hl=…) : celle du public visé par le lien (campagne) ou de la personne qui partage.
export type MetaLang = 'fr' | 'en' | 'nl' | 'bg' | 'ar';
export function metaLang(raw: unknown): MetaLang {
  return raw === 'en' || raw === 'nl' || raw === 'bg' || raw === 'ar' ? raw : 'fr';
}

const TEXTS: Record<MetaLang, {
  description: string;
  clubTitle: (club: string) => string;
  clubDescription: (club: string) => string;
  awayTitle: (city: string, home: string, away: string) => string;
  awayGate: (gate: string) => string;
  matchTail: string;
  dateLocale: string;
  timeZone: string;
}> = {
  fr: {
    description: 'Les supporters de ton club, le jour du match : point de rendez-vous, infos stade et salon du match.',
    clubTitle: (c) => `Rejoins les supporters de ${c} sur FanTravel`,
    clubDescription: (c) => `Les déplacements de ${c} entre supporters : point de rendez-vous, infos stade, salon du match. Gratuit.`,
    awayTitle: (city, h, a) => `Déplacement à ${city} : ${h} – ${a}`,
    awayGate: (g) => `Porte visiteurs : ${g}.`,
    matchTail: 'Point de rendez-vous des supporters, infos stade et salon du match sur FanTravel.',
    dateLocale: 'fr-FR',
    timeZone: 'Europe/Paris',
  },
  en: {
    description: 'Your club’s supporters on match day: meetup point, stadium info and match room.',
    clubTitle: (c) => `Join the ${c} supporters on FanTravel`,
    clubDescription: (c) => `Away days with fellow ${c} supporters: meetup point, stadium info, match room. Free.`,
    awayTitle: (city, h, a) => `Away day in ${city}: ${h} – ${a}`,
    awayGate: (g) => `Away entrance: ${g}.`,
    matchTail: 'Supporters’ meetup point, stadium info and match room on FanTravel.',
    dateLocale: 'en-GB',
    timeZone: 'Europe/London',
  },
  nl: {
    description: 'De supporters van jouw club, op de wedstrijddag: verzamelpunt, stadioninfo en wedstrijdroom.',
    clubTitle: (c) => `Sluit je aan bij de supporters van ${c} op FanTravel`,
    clubDescription: (c) => `Uitwedstrijden van ${c} samen met andere supporters: verzamelpunt, stadioninfo, wedstrijdroom. Gratis.`,
    awayTitle: (city, h, a) => `Uitwedstrijd in ${city}: ${h} – ${a}`,
    awayGate: (g) => `Ingang uitvak: ${g}.`,
    matchTail: 'Verzamelpunt van de supporters, stadioninfo en wedstrijdroom op FanTravel.',
    dateLocale: 'nl-NL',
    timeZone: 'Europe/Amsterdam',
  },
  bg: {
    description: 'Феновете на твоя клуб в деня на мача: сбор, информация за стадиона и чат на мача.',
    clubTitle: (c) => `Присъедини се към феновете на ${c} във FanTravel`,
    clubDescription: (c) => `Гостуванията на ${c} заедно с други фенове: сбор, информация за стадиона, чат на мача. Безплатно.`,
    awayTitle: (city, h, a) => `Гостуване в ${city}: ${h} – ${a}`,
    awayGate: (g) => `Вход за гостите: ${g}.`,
    matchTail: 'Сбор на феновете, информация за стадиона и чат на мача във FanTravel.',
    dateLocale: 'bg-BG',
    timeZone: 'Europe/Sofia',
  },
  ar: {
    description: 'جماهير فريقك في يوم المباراة: مكان التجمّع، معلومات الملعب ودردشة المباراة.',
    clubTitle: (c) => `انضم إلى جماهير ${c} على FanTravel`,
    clubDescription: (c) => `تنقّلات ${c} مع باقي الجماهير: مكان التجمّع، معلومات الملعب، دردشة المباراة. مجانًا.`,
    awayTitle: (city, h, a) => `تنقّل إلى ${city}: ${h} – ${a}`,
    awayGate: (g) => `مدخل جماهير الضيوف: ${g}.`,
    matchTail: 'مكان تجمّع الجماهير ومعلومات الملعب ودردشة المباراة على FanTravel.',
    dateLocale: 'ar-TN-u-nu-latn',
    timeZone: 'Africa/Tunis',
  },
};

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
  lang?: MetaLang;
}

const OG_LOCALES: Record<MetaLang, string> = { fr: 'fr_FR', en: 'en_GB', nl: 'nl_NL', bg: 'bg_BG', ar: 'ar_AR' };

// La page de l'app avec les balises d'aperçu (Open Graph, Twitter) du lien.
export function renderShell(dist: string, meta: PageMeta): string {
  const origin = new URL(appURL).origin;
  const tags = [
    `<meta name="description" content="${escapeAttr(meta.description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="FanTravel" />`,
    `<meta property="og:locale" content="${OG_LOCALES[meta.lang ?? 'fr']}" />`,
    `<meta property="og:title" content="${escapeAttr(meta.title)}" />`,
    `<meta property="og:description" content="${escapeAttr(meta.description)}" />`,
    `<meta property="og:url" content="${escapeAttr(meta.url)}" />`,
    `<meta property="og:image" content="${origin}/og.png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join('\n    ');
  // Remplacement par une fonction : avec une chaîne, replace() lirait les « $& », « $` »… d'un nom de club
  // ou d'un stade (modifiable par les modérateurs) et y recopierait des morceaux de la page.
  return shell(dist).replace(/<title>[^<]*<\/title>/, () => `<title>${escapeAttr(meta.title)}</title>\n    ${tags}`);
}

export function defaultMeta(path = '/', lang: MetaLang = 'fr'): PageMeta {
  return { title: DEFAULT_TITLE, description: TEXTS[lang].description, url: new URL(path, appURL).toString(), lang };
}

const homeClub = alias(club, 'home_club');
const awayClub = alias(club, 'away_club');

export async function matchMeta(matchId: string, clubId: string | null, lang: MetaLang = 'fr'): Promise<PageMeta | null> {
  const tx = TEXTS[lang];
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
  const date = m.kickoffAt.toLocaleString(tx.dateLocale, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: tx.timeZone });
  const forAway = clubId === m.awayId;
  const title = forAway && s?.city ? tx.awayTitle(s.city, m.home, m.away) : `${m.home} – ${m.away}`;
  const details = [
    `${date}${s ? ` · ${s.name}${s.city ? `, ${s.city}` : ''}` : ''}.`,
    s?.awayGate ? tx.awayGate(s.awayGate) : null,
    tx.matchTail,
  ].filter(Boolean);
  const url = new URL(`/m/${m.id}`, appURL);
  if (clubId && (clubId === m.homeId || clubId === m.awayId)) url.searchParams.set('c', clubId);
  return { title, description: details.join(' '), url: url.toString(), lang };
}

export async function clubMeta(clubId: string, lang: MetaLang = 'fr'): Promise<PageMeta | null> {
  if (!isUuid(clubId)) return null;
  const [c] = await db.select({ id: club.id, name: club.name }).from(club).where(eq(club.id, clubId)).limit(1);
  if (!c) return null;
  return {
    title: TEXTS[lang].clubTitle(c.name),
    description: TEXTS[lang].clubDescription(c.name),
    url: new URL(`/c/${c.id}`, appURL).toString(),
    lang,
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
    const campaign = campaignClub(req.query.src);
    if (!campaign) return next();
    res.redirect(302, `/c/${campaign.clubId}?src=${encodeURIComponent(String(req.query.src))}&tab=match&hl=${campaign.lang}`);
  });
  router.get('/m/:matchId', async (req, res, next) => {
    try {
      const clubId = typeof req.query.c === 'string' && isUuid(req.query.c) ? req.query.c : null;
      const lang = metaLang(req.query.hl);
      send(res, (await matchMeta(req.params.matchId, clubId, lang)) ?? defaultMeta('/', lang));
    } catch (err) {
      next(err);
    }
  });
  router.get('/c/:clubId', async (req, res, next) => {
    try {
      const lang = metaLang(req.query.hl);
      send(res, (await clubMeta(req.params.clubId, lang)) ?? defaultMeta('/', lang));
    } catch (err) {
      next(err);
    }
  });
  return router;
}
