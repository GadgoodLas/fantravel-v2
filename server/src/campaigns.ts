// Campagnes en cours : un lien court publié dans une vidéo (fantravel.app/?src=ca, ?src=ca-fb…)
// ouvre directement le club concerné, sur l'onglet Match, au lieu de l'écran « Choisis ton club ».
// Clé = début de la source (« ca » couvre ca, ca-fb, ca-agence…) ; valeur = id du club en ligne.
const CAMPAIGN_CLUBS: Record<string, string> = {
  ca: 'da7a68cc-f1ac-4e55-a39a-cbb5e11ab002', // Club Africain — Zamalek, 28 novembre 2026
  psv: '177814f2-8ad2-4d9c-bae1-a8407e4ec981', // PSV — Real Madrid, 24 novembre 2026
  levski: 'da44a33d-15e6-4b36-8613-2acc865d02e4', // Levski Sofia — OM, 26 novembre 2026
};

export function campaignClub(src: unknown): string | null {
  if (typeof src !== 'string') return null;
  const key = src.toLowerCase().split('-')[0];
  return CAMPAIGN_CLUBS[key] ?? null;
}
