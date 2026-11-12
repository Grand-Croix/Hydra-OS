import type { SnmpV3Credentials } from '@repo/monitoring-common';

import { bmcCredentials, type BmcCredentials } from '../../common/bmc.types';
import { getErrorMessage } from '../../common/error-utils';
import { logDebug } from '../../logger/logger.service';

import { extractBmcIp, getCachedDeviceTelemetry, type ActiveDevicesCache } from './active-devices.service';

export type { BmcCredentials } from '../../common/bmc.types';

export const APP_CLASS_NAME = 'bmc-credentials-lookup';

export interface BmcCredentialsLookup {
  get(deviceId: string): Promise<BmcCredentials | null>;
  /** IP-only resolution for credential-less paths (ICMP ping) — must succeed for devices with no sealed secret. */
  getIp?(deviceId: string): Promise<string | null>;
}

export class StaticBmcCredentialsLookup implements BmcCredentialsLookup {
  private readonly table: Map<string, BmcCredentials>;

  constructor(table: Map<string, BmcCredentials> | Record<string, BmcCredentials>) {
    this.table = table instanceof Map ? new Map(table) : new Map(Object.entries(table));
  }

  async get(deviceId: string): Promise<BmcCredentials | null> {
    return this.table.has(deviceId) ? (this.table.get(deviceId) as BmcCredentials) : null;
  }

  async getIp(deviceId: string): Promise<string | null> {
    return this.table.get(deviceId)?.bmcIp ?? null;
  }
}

// Must byte-match the hub render-request dispatcher's `device_secret` defaults (BMC/USER).
const BMC_SECRET_PURPOSE = 'BMC';
const BMC_SECRET_KIND = 'USER';

export interface OpenedBmcSecret {
  username: string;
  password: string;
}

// fronts every persisted device-secret purpose: BMC, CONSOLE and SNMP
export interface DeviceSecretSource {
  getBmcSecret(
    deviceId: string,
    purpose: string,
    kind: string,
    options?: { jobId?: string },
  ): Promise<OpenedBmcSecret | null>;
  getSnmpV3Secret(deviceId: string, options?: { jobId?: string }): Promise<SnmpV3Credentials | null>;
  getSnmpV2cCommunity(deviceId: string, options?: { jobId?: string }): Promise<string | null>;
}

export class AtomBmcCredentialsLookup implements BmcCredentialsLookup {
  private readonly resolveSecretSource: () => DeviceSecretSource;
  private cachedSource: DeviceSecretSource | null = null;
  private readonly resolveDataCache: () => ActiveDevicesCache;
  private cachedCache: ActiveDevicesCache | null = null;

  constructor(
    secretSource: DeviceSecretSource | (() => DeviceSecretSource),
    dataCache: ActiveDevicesCache | (() => ActiveDevicesCache),
    private readonly jobId: string = '',
  ) {
    this.resolveSecretSource =
      typeof secretSource === 'function' ? secretSource : (): DeviceSecretSource => secretSource;
    this.resolveDataCache = typeof dataCache === 'function' ? dataCache : (): ActiveDevicesCache => dataCache;
  }

  private secretSource(): DeviceSecretSource {
    if (this.cachedSource === null) {
      this.cachedSource = this.resolveSecretSource();
    }
    return this.cachedSource;
  }

  private dataCache(): ActiveDevicesCache {
    if (this.cachedCache === null) {
      this.cachedCache = this.resolveDataCache();
    }
    return this.cachedCache;
  }

  async get(deviceId: string): Promise<BmcCredentials | null> {
    const source = this.secretSource();
    let secret: OpenedBmcSecret | null;
    try {
      secret = await source.getBmcSecret(deviceId, BMC_SECRET_PURPOSE, BMC_SECRET_KIND, { jobId: this.jobId });
    } catch (error) {
      await logDebug(`bmc_creds_lookup: secret fetch failed for ${deviceId}: ${getErrorMessage(error)}`, {
        jobId: this.jobId,
      });
      return null;
    }
    if (secret === null || !secret.username || !secret.password) {
      return null;
    }

    const deviceData = await getCachedDeviceTelemetry(this.dataCache(), deviceId, this.jobId);
    if (deviceData === null) {
      return null;
    }
    const bmcIp = extractBmcIp(deviceData);
    if (!bmcIp) {
      return null;
    }

    return bmcCredentials(bmcIp, secret.username, secret.password);
  }

  async getIp(deviceId: string): Promise<string | null> {
    const deviceData = await getCachedDeviceTelemetry(this.dataCache(), deviceId, this.jobId);
    return deviceData === null ? null : extractBmcIp(deviceData);
  }
}
