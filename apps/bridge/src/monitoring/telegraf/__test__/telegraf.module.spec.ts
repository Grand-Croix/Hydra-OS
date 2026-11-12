import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { ContextLogger } from '../../../logger/logger.service';
import { OwnedDevicesResolverService } from '../owned-devices-resolver.service';
import type {
  ActiveDevicesPort,
  BmcCredentialsLookupPort,
  BridgePartitionerPort,
  InfraTargetsPort,
  PduVendorClassifierPort,
} from '../telegraf-config-writer.types';
import {
  TelegrafRuntimeService,
  type TelegrafBmcCredentialsLookupLike,
  type TelegrafPartitionerLike,
  type TelegrafRuntimeConfig,
} from '../telegraf-runtime.service';
import { TelegrafModule, type TelegrafModuleOptions } from '../telegraf.module';

@Global()
@Module({
  providers: [{ provide: ContextLogger, useValue: new ContextLogger() }],
  exports: [ContextLogger],
})
class LoggerStubModule {}

function stubOptions(): TelegrafModuleOptions {
  const partitioner: BridgePartitionerPort & TelegrafPartitionerLike = {
    owns: () => true,
    start: async () => {},
    stop: async () => {},
  };
  const credsLookup: BmcCredentialsLookupPort & TelegrafBmcCredentialsLookupLike = {
    get: async () => null,
    close: async () => {},
  };
  const activeDevices: ActiveDevicesPort = {
    iterActiveDeviceIds: async function* () {},
    getCachedDeviceTelemetry: async () => null,
  };
  const infraTargets: InfraTargetsPort = {
    extractRole: () => null,
    classifyRole: () => 'server',
  };
  const pduClassifier: PduVendorClassifierPort = {
    classifyPduVendor: () => null,
  };
  const runtimeConfig: TelegrafRuntimeConfig = { outputPath: '/tmp/telegraf-test.conf' };
  const publisherConfig = {
    managerUrl: null,
    pushIntervalSeconds: 10,
    snapshotEveryTicks: 6,
    timeoutMs: 5000,
    timing: {
      activeDeviceRescanMs: 1_800_000,
      unresolvedRetryMs: 60_000,
      snmpProbeMs: 60_000,
      stateRefreshMs: 300_000,
      stateTtlMs: 900_000,
      halfOpenCooldownMs: 300_000,
      targetRefreshMs: 300_000,
    },
    tierThresholds: { degradeAfter: 2, unauthorizedAfter: 3, suspendAfter: 3, recoverSuccesses: 3 },
  };
  return {
    partitioner,
    credsLookup,
    activeDevices,
    infraTargets,
    pduClassifier,
    runtimeConfig,
    publisherConfig,
  };
}

describe('TelegrafModule.forRoot', () => {
  it('resolves the owned-devices resolver and runtime when port adapters are supplied', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LoggerStubModule, TelegrafModule.forRoot(stubOptions())],
    }).compile();
    try {
      expect(moduleRef.get(OwnedDevicesResolverService)).toBeInstanceOf(OwnedDevicesResolverService);
      expect(moduleRef.get(TelegrafRuntimeService)).toBeInstanceOf(TelegrafRuntimeService);
    } finally {
      await moduleRef.close();
    }
  });
});
