import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DynamicModule } from '@nestjs/common';

const GLOBAL_DEFAULTS = {
  removeOnComplete: { age: 86400, count: 5000 },
  removeOnFail: { age: 604800, count: 20000 },
};

const SHARED_CONFIG_TOKEN = 'BULLMQ_CONFIG(default)';

interface ConfigProvider {
  provide: string;
  useValue: Record<string, unknown>;
}

describe('BullModule.forRoot defaultJobOptions (global job retention)', () => {
  const savedEnv = { ...process.env };

  beforeAll(() => {
    process.env.NODE_ENV = 'test';
    const urlKeys = ['DATABASE_URL', 'REDIS_URL', 'BASE_URL', 'S3_ENDPOINT_URL'];
    const plainKeys = [
      'HH_ENV',
      'BROKKR_HUB_PRIVATE_KEY',
      'S3_ACCESS_KEY_ID',
      'S3_BUCKET',
      'S3_SECRET_ACCESS_KEY',
      'BETTER_AUTH_SECRET',
      'DEVICE_TOKEN_PEPPER',
    ];
    for (const k of urlKeys) {
      process.env[k] ??= k === 'DATABASE_URL' ? 'postgresql://stub:stub@localhost:5432/stub' : 'http://localhost';
    }
    process.env.REDIS_URL = 'redis://localhost:6379';
    for (const k of plainKeys) process.env[k] ??= 'stub';
  });

  afterAll(() => {
    process.env = savedEnv;
  });

  // forRoot registers the shared config as a value provider on a dynamic module
  // that Nest stores in the AppModule's reflected imports metadata.
  async function forRootConfigProvider(): Promise<ConfigProvider> {
    const { AppModule } = await import('../app.module');
    const { BullModule } = await import('@nestjs/bullmq');
    const imports = (Reflect.getMetadata('imports', AppModule) ?? []) as DynamicModule[];
    const forRoot = imports.find((entry) => 'module' in entry && entry.module === BullModule);
    expect(forRoot).toBeDefined();
    const provider = (forRoot?.providers ?? []).find(
      (p): p is ConfigProvider => typeof p === 'object' && p !== null && 'provide' in p && p.provide === SHARED_CONFIG_TOKEN,
    );
    expect(provider).toBeDefined();
    return provider as ConfigProvider;
  }

  it('sets bounded removeOnComplete/removeOnFail as the global forRoot default', { timeout: 60_000 }, async () => {
    const provider = await forRootConfigProvider();
    expect(provider.useValue.defaultJobOptions).toEqual(GLOBAL_DEFAULTS);
  });

  it('a queue registered without its own options inherits the global retention defaults', { timeout: 60_000 }, async () => {
    const { AppModule } = await import('../app.module');
    const { BullModule } = await import('@nestjs/bullmq');
    const imports = (Reflect.getMetadata('imports', AppModule) ?? []) as DynamicModule[];
    const forRoot = imports.find((entry) => 'module' in entry && entry.module === BullModule);
    expect(forRoot).toBeDefined();

    const { Test } = await import('@nestjs/testing');
    const moduleRef = await Test.createTestingModule({
      imports: [forRoot as DynamicModule, BullModule.registerQueue({ name: 'port-spec-inherit' })],
    }).compile();
    try {
      // registerQueue merges the shared forRoot config into each queue's options.
      const queue = moduleRef.get<{ opts?: { defaultJobOptions?: unknown } }>('BullQueue_port-spec-inherit', {
        strict: false,
      });
      expect(queue.opts?.defaultJobOptions).toEqual(GLOBAL_DEFAULTS);
    } finally {
      await moduleRef.close();
    }
  });

  it('producers that pass their own per-job options keep them instead of the global defaults', { timeout: 60_000 }, async () => {
    const { BridgeQueueService } = await import('../brokkr-bridge/queue/bridge-queue.service');

    const sealedEnvelope = {
      isZoneEnrolled: vi.fn().mockResolvedValue(true),
      sealHubToBridge: vi
        .fn()
        .mockResolvedValue({ envelope_v: 1, aad: {}, eph_pub: '', ciphertext: '', tag: '' }),
    };
    const service = new BridgeQueueService(
      { host: 'localhost', port: 6379 } as never,
      sealedEnvelope as never,
      { log: vi.fn(), error: vi.fn(), warn: vi.fn() } as never,
      { write: vi.fn() } as never,
    );
    const add = vi.fn().mockResolvedValue({ id: 'added-job' });
    vi.spyOn(service, 'getLifecycleQueue').mockReturnValue({ getJob: vi.fn(), add } as never);

    await service.enqueueSagaJob('zone-1', 'deprovision', 'plan-1', { device_id: 1 }, 'dev');

    expect(add).toHaveBeenCalledWith(
      expect.any(String),
      expect.anything(),
      expect.objectContaining({
        removeOnComplete: { count: 1000 },
        removeOnFail: { count: 5000 },
      }),
    );
  });
});
