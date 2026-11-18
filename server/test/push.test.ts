// Regroupement des notifications du salon : au plus une toutes les 5 minutes par personne et par salon.
import { beforeEach, describe, expect, it } from 'vitest';
import { resetChatThrottle, shouldNotifyChat } from '../src/services/push';

describe('notifications du salon', () => {
  beforeEach(() => resetChatThrottle());

  it('notifie le premier message, puis regroupe pendant 5 minutes', () => {
    const t0 = Date.UTC(2026, 10, 26, 18, 0);
    expect(shouldNotifyChat('u1:m1', t0)).toEqual({ notify: true, count: 1 });
    expect(shouldNotifyChat('u1:m1', t0 + 60_000)).toEqual({ notify: false, count: 1 });
    expect(shouldNotifyChat('u1:m1', t0 + 120_000)).toEqual({ notify: false, count: 2 });
    // Après 5 minutes : une notification qui annonce les 3 messages en attente.
    expect(shouldNotifyChat('u1:m1', t0 + 5 * 60_000 + 1)).toEqual({ notify: true, count: 3 });
  });

  it('chaque personne et chaque salon ont leur propre compteur', () => {
    const t0 = Date.UTC(2026, 10, 26, 18, 0);
    expect(shouldNotifyChat('u1:m1', t0).notify).toBe(true);
    expect(shouldNotifyChat('u2:m1', t0).notify).toBe(true);
    expect(shouldNotifyChat('u1:m2', t0).notify).toBe(true);
  });
});
