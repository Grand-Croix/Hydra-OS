import type { Queue } from 'bullmq';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ContextLogger } from '../../logger/logger.service.js';
import { KEY_SIZE } from '../../zone-crypto/auth-dh.types.js';
import { resetZoneCryptoConfigForTests } from '../../zone-crypto/zone-crypto.config.js';
import {
  clearActiveZoneCryptoSnapshot,
  setActiveZoneCryptoSnapshot,
  type ZoneCryptoSnapshot,
} from '../../zone-crypto/zone-crypto.service.js';
import { BullmqSupervisorService, type SupervisedWorker } from '../bullmq-supervisor.service.js';
import { BullmqModule } from '../bullmq.module.js';

const factories = vi.hoisted(() => {
  function makeIdleWorker(): SupervisedWorker {
    let resolveRun: (() => void) | null = null;
    const runPromise = new Promise<void>((resolve) => {
      resolveRun = resolve;
    });
    return {
      async run() {
        await runPromise;
      },
      async close() {
        if (resolveRun !== null) {
          resolveRun();
          resolveRun = null;
        }
      },
    };
  }
  function makeSweepQueue(name: string): Queue {
    return {
      name,
      client: Promise.resolve({ zrangebyscore: async () => [], zscore: async () => null }),
      toKey: (type: string) => `${name}:${type}`,
      getJob: async () => undefined,
      close: async () => {},
    } as unknown as Queue;
  }
  return {
    createLifecycleWorker: vi.fn(() => makeIdleWorker()),
    createCollectionWorker: vi.fn(() => makeIdleWorker()),
    createLifecycleSweepQueue: vi.fn(() => makeSweepQueue('lifecycle')),
    createCollectionSweepQueue: vi.fn(() => makeSweepQueue('collection')),
  };
});

vi.mock('../../composition/bullmq-factories', () => factories);

function sampleSnapshot(): ZoneCryptoSnapshot {
  return {
    zonePriv: Buffer.alloc(KEY_SIZE, 1),
    zctrlLocalRoot: Buffer.alloc(KEY_SIZE, 2),
    zonePub: Buffer.alloc(KEY_SIZE, 3),
    hubPub: Buffer.alloc(KEY_SIZE, 4),
    enrolledAt: 1_730_000_000_000,
  };
}

function startModule(): { supervisor: BullmqSupervisorService; warning: ReturnType<typeof vi.fn> } {
  const warning = vi.fn(async () => {});
  const logger = {
    info: vi.fn(async () => {}),
    error: vi.fn(async () => {}),
    warning,
    debug: vi.fn(async () => {}),
  } as unknown as ContextLogger;
  const supervisor = new BullmqSupervisorService(logger);
  new BullmqModule(supervisor).onApplicationBootstrap();
  return { supervisor, warning };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe('BullmqModule zone crypto gate', () => {
  afterEach(() => {
    clearActiveZoneCryptoSnapshot();
    resetZoneCryptoConfigForTests();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('does not start job workers until zone crypto loads on a zone controller configured to enroll', async () => {
    vi.stubEnv('BROKKR_HUB_URL', 'https://hub.example.test');
    resetZoneCryptoConfigForTests();

    const { supervisor, warning } = startModule();
    await flush();

    expect(factories.createLifecycleWorker).toHaveBeenCalledTimes(0);
    expect(factories.createCollectionWorker).toHaveBeenCalledTimes(0);
    expect(warning).toHaveBeenCalledTimes(1);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('reason=zone_crypto_not_loaded'));

    setActiveZoneCryptoSnapshot(sampleSnapshot());
    await flush();

    expect(factories.createLifecycleWorker).toHaveBeenCalledTimes(1);
    expect(factories.createCollectionWorker).toHaveBeenCalledTimes(1);
    supervisor.requestShutdown();
    await supervisor.waitForShutdown();
  });

  it('starts job workers immediately on a zone controller with zone crypto enrollment off', async () => {
    vi.stubEnv('BROKKR_HUB_URL', '');
    resetZoneCryptoConfigForTests();

    const { supervisor, warning } = startModule();

    expect(factories.createLifecycleWorker).toHaveBeenCalledTimes(1);
    expect(factories.createCollectionWorker).toHaveBeenCalledTimes(1);
    expect(warning).not.toHaveBeenCalled();
    supervisor.requestShutdown();
    await supervisor.waitForShutdown();
  });

  it('does not warn about waiting when zone crypto is already loaded at start', async () => {
    vi.stubEnv('BROKKR_HUB_URL', 'https://hub.example.test');
    resetZoneCryptoConfigForTests();
    setActiveZoneCryptoSnapshot(sampleSnapshot());

    const { supervisor, warning } = startModule();

    expect(factories.createLifecycleWorker).toHaveBeenCalledTimes(1);
    expect(factories.createCollectionWorker).toHaveBeenCalledTimes(1);
    expect(warning).not.toHaveBeenCalled();
    supervisor.requestShutdown();
    await supervisor.waitForShutdown();
  });
});
