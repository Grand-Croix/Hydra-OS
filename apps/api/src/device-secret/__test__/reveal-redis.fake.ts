// Map-backed stand-in for CONSUME_REVEAL_STASH_LUA's four outcomes; reveal-stash.consume.lua.spec.ts proves real Redis agrees.
import { vi } from 'vitest';

export function revealRedisFake(store: Map<string, string>) {
  return {
    eval: vi.fn(
      async (_script: unknown, _numKeys: unknown, stashKey: unknown, markerKey: unknown, ...argv: unknown[]) => {
        const stash = String(stashKey);
        const marker = String(markerKey);
        const blob = store.get(stash) ?? null;
        store.delete(stash);
        if (store.has(marker)) return ['consumed'];
        if (String(argv[1]) === '1') {
          store.set(marker, '1');
          return ['expired'];
        }
        if (blob !== null) {
          store.set(marker, '1');
          return ['stash', blob];
        }
        return ['none'];
      },
    ),
  };
}
