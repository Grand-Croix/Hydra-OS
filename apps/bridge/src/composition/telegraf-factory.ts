import { classifyRole, extractRole } from '@repo/monitoring-common';
import {
  getCachedDeviceData,
  iterActiveDeviceIds,
  type ActiveDevicesCache,
} from '../monitoring/common/active-devices.service.js';
import {
  AtomBmcCredentialsLookup,
  StaticBmcCredentialsLookup,
  type BmcCredentialsLookup,
  type BmcSecretSource,
} from '../monitoring/common/bmc-credentials-lookup.service.js';
import {
  BridgePartitioner,
  installPartitioner as installPartitionerSingleton,
  type LeaderServiceProvider,
} from '../monitoring/common/partitioning.js';
import { buildMonitoringConfig, buildTelegrafManagerPublisherConfig } from '../monitoring/monitoring.config.js';
import { HealthRecordSensorDemotion } from '../monitoring/telegraf/health-sensor-demotion.js';
import { classifyPduVendor } from '../monitoring/telegraf/pdu-snmp-profiles.js';
import type {
  ActiveDevicesPort,
  BridgePartitionerPort,
  InfraTargetsPort,
  PduVendorClassifierPort,
  SensorDemotionPort,
} from '../monitoring/telegraf/telegraf-config-writer.types.js';
import type {
  TelegrafBmcCredentialsLookupLike,
  TelegrafPartitionerLike,
  TelegrafRuntimeConfig,
} from '../monitoring/telegraf/telegraf-runtime.service.js';
import { readTelegrafRuntimeConfigFromEnv } from '../monitoring/telegraf/telegraf-runtime.service.js';
import type { TelegrafModuleOptions } from '../monitoring/telegraf/telegraf.module.js';

import { getBmcSecretSourceOrThrow } from './bmc-secret-source-holder.js';

export interface TelegrafCache {
  secretHget(key: string, field: string, jobId?: string): Promise<string | null>;
  get(key: string, jobId?: string): Promise<string | null>;
  scan(pattern: string, jobId?: string): Promise<string[]>;
}

export interface TelegrafFactoryOptions {
  cacheProvider?: () => TelegrafCache;
  secretSourceProvider?: () => BmcSecretSource;
  leaderServiceProvider?: LeaderServiceProvider;
  jobId?: string;
  env?: NodeJS.ProcessEnv;
}

export interface TelegrafFactoryHandle {
  moduleOptions: TelegrafModuleOptions;
  orchestratorRuntime: { start(): Promise<void>; stop(): Promise<void> };
  telegrafEnabled: boolean;
}

class StartOncePartitioner implements BridgePartitionerPort, TelegrafPartitionerLike {
  private startPromise: Promise<void> | null = null;

  constructor(private readonly inner: BridgePartitioner) {}

  owns(deviceId: string): boolean {
    return this.inner.owns(deviceId);
  }

  async start(): Promise<void> {
    if (this.startPromise === null) {
      this.startPromise = this.inner.start();
    }
    await this.startPromise;
  }

  async stop(): Promise<void> {
    await this.inner.stop();
  }
}

class CachedActiveDevicesPort implements ActiveDevicesPort {
  constructor(private readonly cacheGetter: () => ActiveDevicesCache) {}

  iterActiveDeviceIds(jobId: string): AsyncIterable<string> {
    return iterActiveDeviceIds(this.cacheGetter(), jobId);
  }

  async getCachedDeviceData(deviceId: string, jobId: string): Promise<Record<string, unknown> | null> {
    return getCachedDeviceData(this.cacheGetter(), deviceId, jobId);
  }
}

class EmptyActiveDevicesPort implements ActiveDevicesPort {
  async *iterActiveDeviceIds(): AsyncGenerator<string, void, void> {}

  async getCachedDeviceData(): Promise<Record<string, unknown> | null> {
    return null;
  }
}

const infraTargetsAdapter: InfraTargetsPort = {
  extractRole: (deviceData) => extractRole(deviceData),
  classifyRole: (role) => classifyRole(role),
};

const pduClassifierAdapter: PduVendorClassifierPort = {
  classifyPduVendor: (deviceData) => classifyPduVendor(deviceData),
};

export function getTelegrafConfig(env: NodeJS.ProcessEnv = process.env): {
  runtimeConfig: TelegrafRuntimeConfig;
  outputPath: string;
} {
  const runtimeConfig = readTelegrafRuntimeConfigFromEnv(env);
  return { runtimeConfig, outputPath: runtimeConfig.outputPath };
}

function buildCredsLookup(
  cacheGetter: (() => TelegrafCache) | undefined,
  secretSourceGetter: () => BmcSecretSource,
  jobId: string,
): BmcCredentialsLookup & TelegrafBmcCredentialsLookupLike {
  if (cacheGetter === undefined) {
    return new StaticBmcCredentialsLookup({});
  }
  return new AtomBmcCredentialsLookup(secretSourceGetter, cacheGetter, jobId);
}

export function buildTelegrafFactory(options: TelegrafFactoryOptions = {}): TelegrafFactoryHandle {
  const env = options.env ?? process.env;
  const monitoringConfig = buildMonitoringConfig(env);
  const { runtimeConfig } = getTelegrafConfig(env);
  const jobId = options.jobId ?? '';

  const leaderServiceProvider: LeaderServiceProvider = options.leaderServiceProvider ?? ((): null => null);

  const innerPartitioner = new BridgePartitioner(leaderServiceProvider, jobId);
  const partitioner: BridgePartitionerPort & TelegrafPartitionerLike = new StartOncePartitioner(innerPartitioner);

  const credsLookup = buildCredsLookup(
    options.cacheProvider,
    options.secretSourceProvider ?? getBmcSecretSourceOrThrow,
    jobId,
  );

  const activeDevices: ActiveDevicesPort = options.cacheProvider
    ? new CachedActiveDevicesPort(options.cacheProvider)
    : new EmptyActiveDevicesPort();

  const cacheProvider = options.cacheProvider;
  const sensorDemotion: SensorDemotionPort | undefined = cacheProvider
    ? new HealthRecordSensorDemotion({ get: (key, j) => cacheProvider().get(key, j) }, jobId)
    : undefined;

  const moduleOptions: TelegrafModuleOptions = {
    partitioner,
    credsLookup,
    activeDevices,
    infraTargets: infraTargetsAdapter,
    pduClassifier: pduClassifierAdapter,
    sensorDemotion,
    runtimeConfig,
    publisherConfig: buildTelegrafManagerPublisherConfig(env),
    jobId,
    installPartitioner: (p) => {
      if (p !== null) {
        installPartitionerSingleton(innerPartitioner);
      }
    },
  };

  const orchestratorRuntime = createOrchestratorBarrier();

  return {
    moduleOptions,
    orchestratorRuntime,
    telegrafEnabled: monitoringConfig.telegrafEnabled,
  };
}

function createOrchestratorBarrier(): { start(): Promise<void>; stop(): Promise<void> } {
  let resolveBarrier: (() => void) | null = null;
  const barrier = new Promise<void>((resolve) => {
    resolveBarrier = resolve;
  });
  let stopped = false;

  return {
    start: async (): Promise<void> => {
      if (stopped) return;
      await barrier;
    },
    stop: async (): Promise<void> => {
      if (stopped) return;
      stopped = true;
      resolveBarrier?.();
    },
  };
}
