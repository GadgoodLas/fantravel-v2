// Page publique d'un déplacement (/deplacement/<match>?hl=nl) : du HTML complet, sans JavaScript, pour Google et
// pour qui cherche « entrée visiteurs, billets » sans connaître l'app. Le bouton mène au match dans l'app
// (source « google »). Proposée aux moteurs seulement s'il y a une fiche du déplacement et que le match n'est pas passé.
import { asc, eq, gte } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { appURL } from '../auth';
import { db } from '../db/client';
import { club, competition, match, matchTrip } from '../db/schema';
import { tripOf, type AwayStatus } from '../services/trip';
import { isUuid } from '../utils/ids';
import { stadiumForMatch } from './matches';
import { escapeAttr as esc, OG_LOCALES, type MetaLang } from './share';

const LANGS: MetaLang[] = ['fr', 'en', 'nl', 'bg', 'ar'];

interface Texts {
  title: (away: string, city: string) => string;
  // Ville du stade inconnue : le nom du match suivi de ceci.
  titleTail: string;
  description: (match: string, date: string) => string;
  status: Record<AwayStatus, string>;
  labels: Record<'kickoff' | 'stadium' | 'expected' | 'entrance' | 'gates' | 'tickets' | 'ticketInfo' | 'transport' | 'banned' | 'notes', string>;
  gates: (minutes: number) => string;
  localTime: string;
  source: string;
  updated: string;
  cta: string;
  about: string;
  dateLocale: string;
  timeZone: string;
}

const TEXTS: Record<MetaLang, Texts> = {
  fr: {
    title: (a, p) => `Supporters de ${a} à ${p} : billets, entrée visiteurs, accès`,
    titleTail: 'billets, entrée visiteurs, accès',
    description: (m, d) => `${m}, ${d}. Conditions du déplacement, billets, entrée visiteurs et transport, avec la source officielle.`,
    status: { unknown: 'Conditions pas encore confirmées', allowed: 'Déplacement autorisé', restricted: 'Déplacement encadré : lis les consignes', banned: 'Déplacement interdit aux visiteurs' },
    labels: { kickoff: 'Coup d’envoi', stadium: 'Stade', expected: 'Consignes officielles attendues', entrance: 'Porte visiteurs', gates: 'Ouverture des portes', tickets: 'Places visiteurs', ticketInfo: 'Billets', transport: 'Y aller', banned: 'Objets interdits', notes: 'Consignes pour ce match' },
    gates: (n) => `${n} min avant le coup d’envoi`,
    localTime: 'heure de Paris',
    source: 'Source',
    updated: 'Mis à jour le',
    cta: 'Voir qui y va et être prévenu',
    about: 'FanTravel est une application gratuite et indépendante, sans lien avec les clubs.',
    dateLocale: 'fr-FR',
    timeZone: 'Europe/Paris',
  },
  en: {
    title: (a, p) => `${a} fans in ${p}: tickets, away entrance, getting there`,
    titleTail: 'tickets, away entrance, getting there',
    description: (m, d) => `${m}, ${d}. Away fan conditions, tickets, away entrance and transport, with the official source.`,
    status: { unknown: 'Conditions not confirmed yet', allowed: 'Away fans allowed', restricted: 'Away fans allowed with restrictions: read the instructions', banned: 'Away fans banned' },
    labels: { kickoff: 'Kick-off', stadium: 'Stadium', expected: 'Official instructions expected', entrance: 'Away fans’ gate', gates: 'Gates open', tickets: 'Away tickets', ticketInfo: 'Tickets', transport: 'Getting there', banned: 'Banned items', notes: 'Instructions for this match' },
    gates: (n) => `${n} min before kick-off`,
    localTime: 'UK time',
    source: 'Source',
    updated: 'Updated',
    cta: 'See who’s going and get notified',
    about: 'FanTravel is a free, independent app, not affiliated with any club.',
    dateLocale: 'en-GB',
    timeZone: 'Europe/London',
  },
  nl: {
    title: (a, p) => `Supporters van ${a} in ${p}: kaarten, ingang uitvak, vervoer`,
    titleTail: 'kaarten, ingang uitvak, vervoer',
    description: (m, d) => `${m}, ${d}. Voorwaarden voor uitsupporters, kaarten, ingang van het uitvak en vervoer, met de officiële bron.`,
    status: { unknown: 'Voorwaarden nog niet bevestigd', allowed: 'Uitsupporters toegestaan', restricted: 'Uitsupporters toegestaan met beperkingen: lees de instructies', banned: 'Uitsupporters niet toegestaan' },
    labels: { kickoff: 'Aftrap', stadium: 'Stadion', expected: 'Officiële instructies verwacht', entrance: 'Ingang uitvak', gates: 'Poorten open', tickets: 'Kaarten uitvak', ticketInfo: 'Kaarten', transport: 'Ernaartoe', banned: 'Verboden voorwerpen', notes: 'Instructies voor deze wedstrijd' },
    gates: (n) => `${n} min voor de aftrap`,
    localTime: 'Nederlandse tijd',
    source: 'Bron',
    updated: 'Bijgewerkt op',
    cta: 'Bekijk wie er gaat en blijf op de hoogte',
    about: 'FanTravel is een gratis, onafhankelijke app en is niet verbonden aan een club.',
    dateLocale: 'nl-NL',
    timeZone: 'Europe/Amsterdam',
  },
  bg: {
    title: (a, p) => `Феновете на ${a} в ${p}: билети, вход за гостите, транспорт`,
    titleTail: 'билети, вход за гостите, транспорт',
    description: (m, d) => `${m}, ${d}. Условия за гостуващите фенове, билети, вход и транспорт, с официалния източник.`,
    status: { unknown: 'Условията още не са потвърдени', allowed: 'Гостуващи фенове са допуснати', restricted: 'Гостуващи фенове са допуснати с ограничения: прочети указанията', banned: 'Гостуващи фенове не се допускат' },
    labels: { kickoff: 'Начало', stadium: 'Стадион', expected: 'Официалните указания се очакват', entrance: 'Вход за гостите', gates: 'Отваряне на входовете', tickets: 'Места за гостите', ticketInfo: 'Билети', transport: 'Как да стигнеш', banned: 'Забранени предмети', notes: 'Указания за този мач' },
    gates: (n) => `${n} мин преди началото`,
    localTime: 'българско време',
    source: 'Източник',
    updated: 'Обновено на',
    cta: 'Виж кой отива и получавай известия',
    about: 'FanTravel е безплатно, независимо приложение без връзка с клубовете.',
    dateLocale: 'bg-BG',
    timeZone: 'Europe/Sofia',
  },
  ar: {
    title: (a, p) => `جماهير ${a} في ${p}: التذاكر وبوابة الضيوف والوصول`,
    titleTail: 'التذاكر وبوابة الضيوف والوصول',
    description: (m, d) => `${m}، ${d}. شروط حضور جماهير الضيوف والتذاكر والبوابة والنقل، مع المصدر الرسمي.`,
    status: { unknown: 'الشروط غير مؤكدة بعد', allowed: 'حضور جماهير الضيوف مسموح', restricted: 'حضور جماهير الضيوف مسموح بقيود: اقرأ التعليمات', banned: 'حضور جماهير الضيوف ممنوع' },
    labels: { kickoff: 'انطلاق المباراة', stadium: 'الملعب', expected: 'التعليمات الرسمية متوقعة', entrance: 'بوابة جماهير الضيوف', gates: 'فتح البوابات', tickets: 'تذاكر الضيوف', ticketInfo: 'التذاكر', transport: 'كيفية الوصول', banned: 'الأغراض الممنوعة', notes: 'تعليمات هذه المباراة' },
    gates: (n) => `${n} دقيقة قبل الانطلاق`,
    localTime: 'بتوقيت تونس',
    source: 'المصدر',
    updated: 'آخر تحديث',
    cta: 'شاهد من سيذهب واحصل على إشعار',
    about: 'FanTravel تطبيق مجاني ومستقل لا علاقة له بالأندية.',
    dateLocale: 'ar-TN-u-nu-latn',
    timeZone: 'Africa/Tunis',
  },
};

const home = alias(club, 'home_club');
const away = alias(club, 'away_club');
const STILL_ON_MS = 3 * 60 * 60 * 1000;

export async function tripPageData(matchId: string) {
  if (!isUuid(matchId)) return null;
  const [m] = await db
    .select({ id: match.id, kickoffAt: match.kickoffAt, home: home.name, away: away.name, awayId: away.id, competition: competition.name })
    .from(match)
    .innerJoin(home, eq(match.homeClubId, home.id))
    .innerJoin(away, eq(match.awayClubId, away.id))
    .innerJoin(competition, eq(match.competitionId, competition.id))
    .where(eq(match.id, matchId))
    .limit(1);
  if (!m) return null;
  return { ...m, trip: await tripOf(m.id), stadium: (await stadiumForMatch(m.id))?.stadium ?? null };
}

type TripPageData = NonNullable<Awaited<ReturnType<typeof tripPageData>>>;

export function tripPageUrl(matchId: string, lang: MetaLang): string {
  return new URL(`/deplacement/${matchId}?hl=${lang}`, appURL).toString();
}

const STYLE = `
.status{border-radius:12px;padding:12px 16px;font-weight:600;background:#1e293b;color:#fff}
.banned{background:#4c1d24;color:#fecaca}
dt{color:#94a3b8;font-size:.85rem;margin-top:16px}dd{margin:2px 0 0;white-space:pre-line}
.cta{display:block;margin:28px 0;padding:14px 20px;border-radius:28px;background:#1d4ed8;color:#fff;text-align:center;text-decoration:none;font-weight:700}`;

export function renderTripPage(data: TripPageData, lang: MetaLang, now = new Date()): string {
  const tx = TEXTS[lang];
  const { trip, stadium } = data;
  const name = `${data.home} – ${data.away}`;
  const kickoff = data.kickoffAt.toLocaleString(tx.dateLocale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: tx.timeZone });
  const day = (d: Date) => d.toLocaleDateString(tx.dateLocale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: tx.timeZone });
  const title = stadium?.city ? tx.title(data.away, stadium.city) : `${name}${lang === 'fr' ? ' :' : ':'} ${tx.titleTail}`;
  const description = tx.description(name, kickoff);
  const indexed = Boolean(trip) && data.kickoffAt.getTime() > now.getTime() - STILL_ON_MS;
  const expected = trip?.expectedOn ? new Date(`${trip.expectedOn}T12:00:00Z`) : null;
  const gates = trip?.gatesOpenMinutes ?? stadium?.gatesOpenMinutes ?? null;

  const rows: [string, string | null][] = [
    [tx.labels.kickoff, `${kickoff} (${tx.localTime})`],
    [tx.labels.stadium, stadium ? [stadium.name, stadium.address, stadium.city].filter(Boolean).join(', ') : null],
    [tx.labels.expected, expected && expected > now ? day(expected) : null],
    [tx.labels.entrance, trip?.entrance ?? stadium?.awayGate ?? null],
    [tx.labels.gates, gates === null ? null : tx.gates(gates)],
    [tx.labels.tickets, trip?.ticketCount == null ? null : trip.ticketCount.toLocaleString(tx.dateLocale)],
    [tx.labels.ticketInfo, trip?.ticketInfo ?? null],
    [tx.labels.transport, trip?.transport ?? null],
    [tx.labels.banned, stadium?.bannedItems ?? null],
    [tx.labels.notes, trip?.notes ?? null],
  ];
  const appLink = `/m/${data.id}?c=${data.awayId}&src=google&hl=${lang}`;
  const status = trip?.awayStatus ?? 'unknown';

  return `<!doctype html>
<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
${indexed ? '' : '<meta name="robots" content="noindex" />\n'}<link rel="canonical" href="${esc(tripPageUrl(data.id, lang))}" />
${LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${esc(tripPageUrl(data.id, l))}" />`).join('\n')}
<meta property="og:type" content="website" />
<meta property="og:site_name" content="FanTravel" />
<meta property="og:locale" content="${OG_LOCALES[lang]}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${esc(tripPageUrl(data.id, lang))}" />
<meta property="og:image" content="${esc(new URL('/og.png', appURL).toString())}" />
<link rel="icon" href="/icon.svg" />
<link rel="stylesheet" href="/legal.css" />
<style>${STYLE}</style>
</head>
<body>
<main>
<p><a href="/">FanTravel</a></p>
<h1>${esc(title)}</h1>
<p class="muted">${esc(name)} · ${esc(data.competition)}</p>
<p class="status${status === 'banned' ? ' banned' : ''}">${esc(tx.status[status])}</p>
<dl>
${rows
  .filter((r): r is [string, string] => Boolean(r[1]))
  .map(([label, value]) => `<dt>${esc(label)}</dt><dd><bdi>${esc(value)}</bdi></dd>`)
  .join('\n')}
</dl>
${trip ? `<p class="muted">${esc(tx.source)}${lang === 'fr' ? ' :' : ':'} <a href="${esc(trip.sourceUrl)}" rel="noreferrer">${esc(new URL(trip.sourceUrl).hostname)}</a> · ${esc(tx.updated)} ${esc(day(trip.updatedAt))}</p>` : ''}
<a class="cta" href="${esc(appLink)}">${esc(tx.cta)}</a>
<p class="muted">${esc(tx.about)}</p>
</main>
</body>
</html>`;
}

// Les déplacements à venir qui ont une fiche, dans chaque langue.
export async function sitemapXml(now = new Date()): Promise<string> {
  const trips = await db
    .select({ id: match.id, updatedAt: matchTrip.updatedAt })
    .from(matchTrip)
    .innerJoin(match, eq(matchTrip.matchId, match.id))
    .where(gte(match.kickoffAt, new Date(now.getTime() - STILL_ON_MS)))
    .orderBy(asc(match.kickoffAt))
    .limit(5000);
  const urls = trips.flatMap((t) => LANGS.map((l) => `<url><loc>${esc(tripPageUrl(t.id, l))}</loc><lastmod>${t.updatedAt.toISOString()}</lastmod></url>`));
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>${esc(new URL('/', appURL).toString())}</loc></url>
${urls.join('\n')}
</urlset>
`;
}
