// Navigateurs intégrés (Facebook, Instagram…) : Google y refuse la connexion.
import { describe, expect, it } from 'vitest';
import { isInAppBrowser } from '../../src/lib/inApp';

describe('navigateur intégré', () => {
  it('reconnaît Facebook, Instagram et TikTok', () => {
    expect(isInAppBrowser('Mozilla/5.0 (iPhone) Mobile/15E148 [FBAN/FBIOS;FBAV/450.0]')).toBe(true);
    expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/450.0]')).toBe(true);
    expect(isInAppBrowser('Mozilla/5.0 (iPhone) Mobile/15E148 Instagram 310.0')).toBe(true);
    expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 14) musical_ly_2024 TikTok')).toBe(true);
  });
  it('laisse tranquilles les vrais navigateurs', () => {
    expect(isInAppBrowser('Mozilla/5.0 (iPhone) Version/17.0 Mobile/15E148 Safari/604.1')).toBe(false);
    expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36')).toBe(false);
  });
});
