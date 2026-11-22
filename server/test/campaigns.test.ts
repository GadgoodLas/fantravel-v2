// Liens de campagne : la source mène au bon club, quelle que soit sa variante.
import { describe, expect, it } from 'vitest';
import { campaignClub } from '../src/campaigns';

describe('liens de campagne', () => {
  it('reconnaît une campagne et ses variantes', () => {
    const ca = campaignClub('ca');
    expect(ca).toMatch(/^[0-9a-f-]{36}$/);
    expect(campaignClub('ca-fb')).toBe(ca);
    expect(campaignClub('CA-agence')).toBe(ca);
    expect(campaignClub('psv')).not.toBe(ca);
  });

  it('ignore les autres sources', () => {
    expect(campaignClub('partage')).toBeNull();
    expect(campaignClub('story')).toBeNull();
    expect(campaignClub(undefined)).toBeNull();
    expect(campaignClub(['ca'])).toBeNull();
  });
});
