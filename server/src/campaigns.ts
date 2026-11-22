// Campagnes en cours : un lien court publié dans une vidéo (fantravel.app/?src=ca, ?src=ca-fb…)
// ouvre directement le club concerné, sur l'onglet Match, au lieu de l'écran « Choisis ton club ».
// Clé = début de la source (« ca » couvre ca, ca-fb, ca-agence…) ; valeur = id du club en ligne.
// lang = langue de l'aperçu du lien (WhatsApp, Facebook…), celle du public visé ; l'app, elle, suit le téléphone.
const CAMPAIGNS: Record<string, { clubId: string; lang: 'fr' | 'en' | 'nl' | 'bg' | 'ar' }> = {
  ca: { clubId: 'da7a68cc-f1ac-4e55-a39a-cbb5e11ab002', lang: 'ar' }, // Club Africain — Zamalek, 28 novembre 2026
  psv: { clubId: '177814f2-8ad2-4d9c-bae1-a8407e4ec981', lang: 'nl' }, // PSV — Real Madrid, 24 novembre 2026
  levski: { clubId: 'da44a33d-15e6-4b36-8613-2acc865d02e4', lang: 'bg' }, // Levski Sofia — OM, 26 novembre 2026
};

export function campaignClub(src: unknown): { clubId: string; lang: 'fr' | 'en' | 'nl' | 'bg' | 'ar' } | null {
  if (typeof src !== 'string') return null;
  const key = src.toLowerCase().split('-')[0];
  return CAMPAIGNS[key] ?? null;
}
