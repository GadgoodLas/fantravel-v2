// « 23 supporters y vont » : bon pluriel dans les 5 langues (l'arabe a 6 formes), seuil d'affichage.
import { describe, expect, it } from 'vitest';
import { pluralText } from '../../src/i18n';
import { goingShown } from '../../src/components/GoingCount';

describe('nombre de supporters qui y vont', () => {
  it('français, anglais, néerlandais, bulgare : singulier et pluriel', () => {
    expect(pluralText('fr', 'going.count', 1)).toBe('1 supporter y va');
    expect(pluralText('fr', 'going.count', 23)).toBe('23 supporters y vont');
    expect(pluralText('en', 'going.count', 23)).toBe('23 fans are going');
    expect(pluralText('nl', 'going.count', 3)).toBe('3 supporters gaan');
    expect(pluralText('bg', 'going.count', 3)).toBe('3 фенове отиват');
    // Séparateur de milliers de la langue.
    expect(pluralText('fr', 'going.count', 1200)).toBe('1 200 supporters y vont');
  });

  it('arabe : chaque forme au bon nombre, chiffres latins', () => {
    expect(pluralText('ar', 'going.count', 1)).toBe('سيذهب مشجع واحد');
    expect(pluralText('ar', 'going.count', 2)).toBe('سيذهب مشجعان');
    expect(pluralText('ar', 'going.count', 3)).toBe('سيذهب 3 مشجعين');
    expect(pluralText('ar', 'going.count', 10)).toBe('سيذهب 10 مشجعين');
    expect(pluralText('ar', 'going.count', 11)).toBe('سيذهب 11 مشجعًا');
    expect(pluralText('ar', 'going.count', 23)).toBe('سيذهب 23 مشجعًا');
    expect(pluralText('ar', 'going.count', 100)).toBe('سيذهب 100 مشجع');
    expect(pluralText('ar', 'going.count', 103)).toBe('سيذهب 103 مشجعين');
  });

  it('pas de nombre sous 3', () => {
    expect([0, 1, 2, 3, 23].map(goingShown)).toEqual([false, false, false, true, true]);
  });
});
