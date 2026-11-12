// Pins the lease bytes RedisLeaseStore.put writes, and their read-back, to the dhcp-lease-record-v1 golden corpus;
// the hub-side decode is pinned in apps/api/src/brokkr-bridge/dhcp/__test__/dhcp-lease-golden.spec.ts.
import { describe, expect, it } from 'vitest';

import { loadCorpus } from '../../../__test__/load-corpus.js';
import type { LeaseRecord } from '../lease-record.js';
import { RedisLeaseStore } from '../redis-lease-store.js';

import { FakeRedisLeaseCache } from './fake-redis-lease-cache.js';

interface LeaseVector {
  name: string;
  now_seconds: number;
  input: LeaseRecord;
  key: string;
  wire: string;
  bytes: string;
  ttl_seconds: number;
}

interface LeaseCorpus {
  version: string;
  zone_id: string;
  vectors: LeaseVector[];
}

const corpus = loadCorpus<LeaseCorpus>({
  name: 'dhcp-lease-record-v1',
  sha256: 'a7fa8fa490774a5ce8f058d6bb4b96540855b6399aa8afc0fdea233095320b3e',
  minVectors: { vectors: 3 },
});

function storeAt(nowSeconds: number, cache: FakeRedisLeaseCache): RedisLeaseStore {
  return new RedisLeaseStore(
    () => cache,
    () => nowSeconds,
    { warn: () => undefined },
  );
}

describe('dhcp-lease-record-v1 golden corpus (bridge lease store)', () => {
  it.each(corpus.vectors.map((v) => [v.name, v] as const))('%s writes the golden lease bytes', async (_l, v) => {
    const cache = new FakeRedisLeaseCache();

    await storeAt(v.now_seconds, cache).put(v.input);

    expect([...cache.store.entries()]).toEqual([[v.key, v.bytes]]);
    expect(cache.ttls.get(v.key)).toBe(v.ttl_seconds);
    expect(v.wire).toBe(`${corpus.zone_id}:${v.key}`);
  });

  it.each(corpus.vectors.map((v) => [v.name, v] as const))('%s reads back as the same lease', async (_l, v) => {
    const cache = new FakeRedisLeaseCache();
    cache.store.set(v.key, v.bytes);

    expect(await storeAt(v.now_seconds, cache).loadAll()).toEqual([JSON.parse(v.bytes)]);
  });
});
