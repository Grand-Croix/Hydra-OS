import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ContextLogger } from '../../logger/logger.service';
import {
  getPartitioner,
  installPartitioner as installPartitionerSingleton,
} from '../../monitoring/common/partitioning';
import { TelegrafRuntimeService } from '../../monitoring/telegraf/telegraf-runtime.service';
import { TelegrafModule } from '../../monitoring/telegraf/telegraf.module';
import { buildTelegrafFactory, type TelegrafCache } from '../telegraf-factory';
import { resetTelegrafFactoryForTests } from '../telegraf-singleton';

@Global()
@Module({
  providers: [{ provide: ContextLogger, useValue: new ContextLogger() }],
  exports: [ContextLogger],
})
class LoggerStubModule {}

class EmptyCache implements TelegrafCache {
  async secretHget(): Promise<string | null> {
    return null;
  }
  async get(): Promise<string | null> {
    return null;
  }
  async scan(): Promise<string[]> {
    return [];
  }
}

function clearPartitionerSingleton(): void {
  installPartitionerSingleton({
    owns: () => false,
    start: async () => {},
    stop: async () => {},
  } as unknown as Parameters<typeof installPartitionerSingleton>[0]);
}

describe('telegraf factory composition', () => {
  let tmpDir: string;

  beforeEach(() => {
    resetTelegrafFactoryForTests();
    tmpDir = mkdtempSync(join(tmpdir(), 'telegraf-factory-'));
  });

  afterEach(() => {
    resetTelegrafFactoryForTests();
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch (error) {
      void error;
    }
  });

  it('builds TelegrafModuleOptions that TelegrafModule.forRoot resolves end-to-end', async () => {
    const env = { TELEGRAF_OWNED_CONF_PATH: join(tmpDir, 'owned.conf') };
    const handle = buildTelegrafFactory({
      cacheProvider: () => new EmptyCache(),
      env,
    });

    const moduleRef = await Test.createTestingModule({
      imports: [LoggerStubModule, TelegrafModule.forRoot(handle.moduleOptions)],
    }).compile();
    try {
      const runtime = moduleRef.get(TelegrafRuntimeService);
      expect(runtime).toBeInstanceOf(TelegrafRuntimeService);
    } finally {
      await moduleRef.close();
    }
  });

  it('installPartitioner side effect registers the partitioner singleton via partitioning module', async () => {
    clearPartitionerSingleton();
    const handle = buildTelegrafFactory({
      cacheProvider: () => new EmptyCache(),
      env: { TELEGRAF_OWNED_CONF_PATH: join(tmpDir, 'owned.conf') },
    });

    const before = getPartitioner();

    handle.moduleOptions.installPartitioner?.(handle.moduleOptions.partitioner);

    const after = getPartitioner();
    expect(after).not.toBe(before);
    expect(typeof after?.owns).toBe('function');
  });

  it('reports telegrafEnabled from TELEGRAF_ENABLED', () => {
    const enabled = buildTelegrafFactory({
      cacheProvider: () => new EmptyCache(),
      env: { TELEGRAF_ENABLED: 'true', TELEGRAF_OWNED_CONF_PATH: join(tmpDir, 'owned.conf') },
    });
    expect(enabled.telegrafEnabled).toBe(true);

    const disabled = buildTelegrafFactory({
      cacheProvider: () => new EmptyCache(),
      env: { TELEGRAF_OWNED_CONF_PATH: join(tmpDir, 'owned.conf') },
    });
    expect(disabled.telegrafEnabled).toBe(false);
  });
});
