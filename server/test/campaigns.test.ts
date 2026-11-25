// Liens de campagne : la source mène au bon club, quelle que soit sa variante.
import { describe, expect, it } from 'vitest';
import { campaignClub } from '../src/campaigns';

describe('liens de campagne', () => {
  it('reconnaît une campagne et ses variantes', () => {
    const ca = campaignClub('ca');
    expect(ca?.clubId).toMatch(/^[0-9a-f-]{36}$/);
    expect(ca?.lang).toBe('ar');
    expect(campaignClub('psv')?.lang).toBe('nl');
    expect(campaignClub('celtic-fb')?.lang).toBe('en');
    expect(campaignClub('ca-fb')).toBe(ca);
    expect(campaignClub('CA-agence')).toBe(ca);
    expect(campaignClub('psv')?.clubId).not.toBe(ca?.clubId);
  });

  it('ignore les autres sources', () => {
    expect(campaignClub('partage')).toBeNull();
    expect(campaignClub('story')).toBeNull();
    expect(campaignClub(undefined)).toBeNull();
    expect(campaignClub(['ca'])).toBeNull();
  });
});
