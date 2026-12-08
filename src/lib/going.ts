// « 23 supporters y vont » : seuil d'affichage et pluriels, partagés par l'app et par le serveur
// (aperçu des liens partagés). Sans React, pour que le serveur puisse l'importer.
// Sous le seuil, pas de chiffre (un petit nombre décourage) ; au-dessus, toujours le vrai nombre.

export type GoingLocale = 'fr' | 'en' | 'nl' | 'bg' | 'ar';

export const GOING_THRESHOLD = 3;

export function goingShown(count: number): boolean {
  return count >= GOING_THRESHOLD;
}

// Arabe : chiffres latins, comme en Tunisie et au Maroc.
const NUMBER_LOCALES: Record<GoingLocale, string> = { fr: 'fr-FR', en: 'en-GB', nl: 'nl-NL', bg: 'bg-BG', ar: 'ar-TN-u-nu-latn' };

// Textes qui changent selon le nombre, choisis par Intl.PluralRules : « other » toujours,
// les autres formes quand la langue en a (l'arabe en a 6 : zero, one, two, few, many, other).
type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
export type PluralKey = 'going.count';

const plurals: Record<GoingLocale, Record<PluralKey, PluralForms>> = {
  fr: { 'going.count': { one: '{n} supporter y va', other: '{n} supporters y vont' } },
  en: { 'going.count': { one: '{n} fan is going', other: '{n} fans are going' } },
  nl: { 'going.count': { one: '{n} supporter gaat', other: '{n} supporters gaan' } },
  bg: { 'going.count': { one: '{n} фен отива', other: '{n} фенове отиват' } },
  // Phrase verbale (le verbe reste au singulier) ; le nom suit la règle du nombre :
  // 3 à 10 pluriel, 11 à 99 singulier à l'accusatif, 100 et plus singulier au génitif.
  ar: {
    'going.count': {
      zero: 'سيذهب {n} مشجع',
      one: 'سيذهب مشجع واحد',
      two: 'سيذهب مشجعان',
      few: 'سيذهب {n} مشجعين',
      many: 'سيذهب {n} مشجعًا',
      other: 'سيذهب {n} مشجع',
    },
  },
};

export function pluralText(locale: GoingLocale, key: PluralKey, n: number): string {
  const forms = plurals[locale][key];
  const text = forms[new Intl.PluralRules(locale).select(n)] ?? forms.other;
  return text.replaceAll('{n}', new Intl.NumberFormat(NUMBER_LOCALES[locale]).format(n));
}
