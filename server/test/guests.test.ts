// Prénom, jeton et limite des présences sans compte.
import { beforeEach, describe, expect, it } from 'vitest';
import { cleanFirstName, GUESTS_PER_WINDOW, guestsOpen, guestTokenHash, resetGuestLimits, tooManyGuests } from '../src/services/guests';

beforeEach(resetGuestLimits);

describe('présence sans compte', () => {
  it('prénom : lettres de toutes les écritures ; ni lien, ni numéro, ni caractère invisible', () => {
    for (const ok of ['Momo', ' Jean-Luc ', 'N’Golo', 'محمد', 'Иван', 'Zoë']) expect(cleanFirstName(ok)).toBe(ok.trim());
    for (const bad of ['', 'A', 'x'.repeat(31), 'http://x', 'site.com', '0612345678', '<b>', 'a\u202Eb', '- -', null, 12]) expect(cleanFirstName(bad)).toBeNull();
  });

  it('jeton : 32 octets en hexadécimal, haché', () => {
    expect(guestTokenHash('a'.repeat(64))).toMatch(/^[0-9a-f]{64}$/);
    expect(guestTokenHash('a'.repeat(64))).not.toBe('a'.repeat(64));
    for (const bad of ['court', 'Z'.repeat(64), undefined, ['a'.repeat(64)]]) expect(guestTokenHash(bad)).toBeNull();
  });

  it('fermé 3 h après le coup d’envoi', () => {
    const k = new Date('2026-12-05T16:00:00Z');
    expect(guestsOpen(k, new Date('2026-12-05T19:00:00Z'))).toBe(true);
    expect(guestsOpen(k, new Date('2026-12-05T19:00:01Z'))).toBe(false);
  });

  it('limite par adresse, qui se rouvre après dix minutes', () => {
    for (let i = 0; i < GUESTS_PER_WINDOW; i++) expect(tooManyGuests('1.1.1.1', 0)).toBe(false);
    expect(tooManyGuests('1.1.1.1', 0)).toBe(true);
    expect(tooManyGuests('2.2.2.2', 0)).toBe(false);
    expect(tooManyGuests('1.1.1.1', 600_001)).toBe(false);
  });
});
