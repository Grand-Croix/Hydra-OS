import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildStartupArgs, closeZoneCryptoBootstrapCache } from '../startup-args.js';

const { closeSpy, syncDiscoveryImagesSpy } = vi.hoisted(() => {
  vi.stubEnv('BRIDGE_API_VERSION', '9.9.9');
  return {
    closeSpy: vi.fn(() => Promise.resolve()),
    syncDiscoveryImagesSpy: vi.fn(() => Promise.resolve({ ran: [], empty: [] })),
  };
});

vi.mock('../../common/redis/redis-client/redis.client.js', () => ({
  RedisClient: class {
    close = closeSpy;
  },
}));

vi.mock('../../sync/discovery-sync.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../sync/discovery-sync.js')>()),
  syncDiscoveryImages: syncDiscoveryImagesSpy,
}));

afterAll(() => {
  vi.unstubAllEnvs();
});

describe('buildStartupArgs', () => {
  it('startup args carry the zone-controller version from BRIDGE_API_VERSION, not BRIDGE_VERSION', () => {
    expect(buildStartupArgs({ BRIDGE_VERSION: '0.0.0' }).sync.appConfig.version).toBe('9.9.9');
  });

  it('startup discovery sync always hashes the cache on disk so a restart heals drifted images', async () => {
    await buildStartupArgs({}).sync.syncDiscoveryImages?.('j');

    expect(syncDiscoveryImagesSpy).toHaveBeenCalledWith(expect.anything(), 'j', { verifyOnDisk: true });
  });
});

describe('closeZoneCryptoBootstrapCache', () => {
  beforeEach(() => {
    closeSpy.mockClear();
  });

  afterEach(async () => {
    await closeZoneCryptoBootstrapCache();
  });

  it('closes the client held by the bootstrap cache singleton exactly once', async () => {
    buildStartupArgs({}).zoneCryptoBootstrap.createBootstrap('job-1');

    await closeZoneCryptoBootstrapCache();

    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('clears the singleton so a repeat call does not close the same client twice', async () => {
    buildStartupArgs({}).zoneCryptoBootstrap.createBootstrap('job-1');

    await closeZoneCryptoBootstrapCache();
    await closeZoneCryptoBootstrapCache();

    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('resolves without closing anything when the cache was never created', async () => {
    await expect(closeZoneCryptoBootstrapCache()).resolves.toBeUndefined();
    expect(closeSpy).not.toHaveBeenCalled();
  });
});
