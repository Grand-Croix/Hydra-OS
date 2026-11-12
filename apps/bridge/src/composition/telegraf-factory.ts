import {
  classifyRole,
  deviceMonitoringStateKey,
  extractRole,
  MONITORING_EVENTS_QUEUE,
  TELEGRAF_CONFIG_CHANGED_EVENT,
  TELEGRAF_ZONE_CONFIG_KEY,
  type DeviceMonitoringState,
  type DeviceSnmpCredentials,
} from '@repo/monitoring-common';
import { QueueEvents, type QueueEventsListener } from 'bullmq';
import { z } from 'zod';
import { getBullmqConfig } from '../bullmq/bullmq.config.js';
import { getErrorMessage } from '../common/error-utils.js';
import { loadRedisConfig } from '../common/redis/redis-client/redis.config.js';
import { readAtom } from '../device-record/atom/atom-fetcher.js';
import { logWarning } from '../logger/logger.service.js';
import {
  getCachedDeviceTelemetry,
  iterActiveDeviceIds,
  type ActiveDevicesCache,
} from '../monitoring/common/active-devices.service.js';
import {
  AtomBmcCredentialsLookup,
  StaticBmcCredentialsLookup,
  type BmcCredentialsLookup,
  type DeviceSecretSource,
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
  DeviceMonitoringStatePort,
  InfraTargetsPort,
  PduVendorClassifierPort,
  SensorDemotionPort,
  SnmpCredentialsLookupPort,
  ZoneTelegrafConfigEventsPort,
  ZoneTelegrafConfigPort,
} from '../monitoring/telegraf/telegraf-config-writer.types.js';
import type {
  TelegrafBmcCredentialsLookupLike,
  TelegrafPartitionerLike,
  TelegrafRuntimeConfig,
} from '../monitoring/telegraf/telegraf-runtime.service.js';
import { readTelegrafRuntimeConfigFromEnv } from '../monitoring/telegraf/telegraf-runtime.service.js';
import type { TelegrafModuleOptions } from '../monitoring/telegraf/telegraf.module.js';
import { toBullmqConnection } from './bullmq-factories.js';

import { getDeviceSecretSourceOrThrow } from './device-secret-source-holder.js';

export interface TelegrafCache {
  secretHget(key: string, field: string, jobId?: string): Promise<string | null>;
  get(key: string, jobId?: string): Promise<string | null>;
  set(key: string, value: string, ttl?: number, jobId?: string): Promise<unknown>;
  scan(pattern: string, jobId?: string): Promise<string[]>;
}

export interface TelegrafFactoryOptions {
  cacheProvider?: () => TelegrafCache;
  secretSourceProvider?: () => DeviceSecretSource;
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

class AtomZoneTelegrafConfigPort implements ZoneTelegrafConfigPort {
  constructor(private readonly cacheGetter: () => TelegrafCache) {}

  async read(jobId: string): Promise<unknown> {
    return readAtom(this.cacheGetter(), TELEGRAF_ZONE_CONFIG_KEY, z.unknown(), { jobId });
  }
}

class CacheDeviceMonitoringStatePort implements DeviceMonitoringStatePort {
  constructor(private readonly cacheGetter: () => TelegrafCache) {}

  async write(deviceId: string, state: DeviceMonitoringState, ttlSeconds: number, jobId: string): Promise<void> {
    await this.cacheGetter().set(deviceMonitoringStateKey(deviceId), JSON.stringify(state), ttlSeconds, jobId);
  }
}

// v3 wins over a v2c secret; the hub deletes the superseded kind's atom, so both are present only briefly.
// a failed read throws, so the resolver retries the device instead of caching it as having none
class SecretSourceSnmpCredentialsLookup implements SnmpCredentialsLookupPort {
  constructor(
    private readonly secretSource: () => DeviceSecretSource,
    private readonly jobId: string,
  ) {}

  async get(deviceId: string): Promise<DeviceSnmpCredentials | null> {
    const v3 = await this.secretSource().getSnmpV3Secret(deviceId, { jobId: this.jobId });
    if (v3 !== null) return { version: '3', v3 };
    const community = await this.secretSource().getSnmpV2cCommunity(deviceId, { jobId: this.jobId });
    return community === null ? null : { version: '2c', community };
  }
}

interface TelegrafConfigEventsListener extends QueueEventsListener {
  [TELEGRAF_CONFIG_CHANGED_EVENT]: () => void;
}

// each QueueEvents listener reads the queue's event stream independently, so every bridge in the zone
// hears the hub's announcement; it resumes from its last event id after a reconnect.
class QueueEventsZoneTelegrafConfigEvents implements ZoneTelegrafConfigEventsPort {
  private queueEvents: QueueEvents | null = null;

  constructor(private readonly jobId: string) {}

  start(onChange: () => void): void {
    this.queueEvents = new QueueEvents(MONITORING_EVENTS_QUEUE, {
      prefix: getBullmqConfig().bullmqPrefix,
      connection: toBullmqConnection(loadRedisConfig()),
    });
    this.queueEvents.on<TelegrafConfigEventsListener>(TELEGRAF_CONFIG_CHANGED_EVENT, onChange);
    this.queueEvents.on('error', (error) => {
      void logWarning(`monitoring events listener error: ${getErrorMessage(error)}`, { jobId: this.jobId });
    });
  }

  async close(): Promise<void> {
    await this.queueEvents?.close();
  }
}

class CachedActiveDevicesPort implements ActiveDevicesPort {
  private deviceIds: string[] = [];
  private scannedAt = 0;

  constructor(private readonly cacheGetter: () => ActiveDevicesCache) {}

  async *iterActiveDeviceIds(jobId: string, rescanMs: number): AsyncGenerator<string, void, void> {
    // an empty result is never cached, so a bridge that is still warming up picks devices up next tick
    if (this.deviceIds.length === 0 || Date.now() - this.scannedAt >= rescanMs) {
      const scanned: string[] = [];
      for await (const id of iterActiveDeviceIds(this.cacheGetter(), jobId)) scanned.push(id);
      this.deviceIds = scanned;
      this.scannedAt = Date.now();
    }
    yield* this.deviceIds;
  }

  async getCachedDeviceTelemetry(deviceId: string, jobId: string): Promise<Record<string, unknown> | null> {
    return getCachedDeviceTelemetry(this.cacheGetter(), deviceId, jobId);
  }
}

class EmptyActiveDevicesPort implements ActiveDevicesPort {
  async *iterActiveDeviceIds(): AsyncGenerator<string, void, void> {}

  async getCachedDeviceTelemetry(): Promise<Record<string, unknown> | null> {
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
  secretSourceGetter: () => DeviceSecretSource,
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

  const secretSourceGetter = options.secretSourceProvider ?? getDeviceSecretSourceOrThrow;
  const credsLookup = buildCredsLookup(options.cacheProvider, secretSourceGetter, jobId);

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
    zoneConfig: cacheProvider ? new AtomZoneTelegrafConfigPort(cacheProvider) : undefined,
    zoneConfigEvents: cacheProvider ? new QueueEventsZoneTelegrafConfigEvents(jobId) : undefined,
    deviceStates: cacheProvider ? new CacheDeviceMonitoringStatePort(cacheProvider) : undefined,
    snmpCreds: cacheProvider ? new SecretSourceSnmpCredentialsLookup(secretSourceGetter, jobId) : undefined,
    pduSnmpCommunity: env.PDU_SNMP_COMMUNITY?.trim() || null,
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
