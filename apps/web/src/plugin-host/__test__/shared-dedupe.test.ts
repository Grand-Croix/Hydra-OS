import { BROWSER_SHARED_PACKAGES } from '@hydrahost/plugins-config/shared';
import { REACT_SINGLETON_DEDUPE } from '@repo/vite-config/dedupe';
import { describe, expect, it } from 'vitest';

describe('the web dedupe list', () => {
  it('shares every React singleton with operator-root plugins', () => {
    expect(REACT_SINGLETON_DEDUPE.filter((name) => !BROWSER_SHARED_PACKAGES.includes(name))).toEqual([]);
  });
});
