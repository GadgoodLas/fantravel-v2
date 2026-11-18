// Les routes de test ne doivent jamais exister en production, même si le réglage est oublié.
import { afterEach, describe, expect, it } from 'vitest';
import { testHooksEnabled } from '../src/routes/testHooks';

const saved = { hooks: process.env.E2E_TEST_HOOKS, env: process.env.NODE_ENV };
function restore(key: 'E2E_TEST_HOOKS' | 'NODE_ENV', value: string | undefined) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}
afterEach(() => {
  restore('E2E_TEST_HOOKS', saved.hooks);
  restore('NODE_ENV', saved.env);
});

describe('routes de test', () => {
  it('désactivées par défaut', () => {
    delete process.env.E2E_TEST_HOOKS;
    expect(testHooksEnabled()).toBe(false);
  });
  it('jamais en production', () => {
    process.env.E2E_TEST_HOOKS = '1';
    process.env.NODE_ENV = 'production';
    expect(testHooksEnabled()).toBe(false);
  });
  it('actives seulement si demandées hors production', () => {
    process.env.E2E_TEST_HOOKS = '1';
    process.env.NODE_ENV = 'test';
    expect(testHooksEnabled()).toBe(true);
  });
});
