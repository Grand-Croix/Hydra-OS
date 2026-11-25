import { deviceSnmpSourceSchema, type DeviceSnmpCredentials, type SnmpV3Credentials } from '@repo/monitoring-common';

import { bmcCredentials, type BmcCredentials } from '../../common/bmc.types';
import { getErrorMessage } from '../../common/error-utils';
import { logDebug } from '../../logger/logger.service';
import type { GetBmcSecretOptions } from '../../zone-crypto/device-secret-atom.service';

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

export type SecretLookupOptions = GetBmcSecretOptions;

// fronts every persisted device-secret purpose: BMC, CONSOLE and SNMP
export interface DeviceSecretSource {
  getBmcSecret(
    deviceId: string,
    purpose: string,
    kind: string,
    options?: SecretLookupOptions,
  ): Promise<OpenedBmcSecret | null>;
  getSnmpV3Secret(deviceId: string, options?: SecretLookupOptions): Promise<SnmpV3Credentials | null>;
  getSnmpV2cCommunity(deviceId: string, options?: SecretLookupOptions): Promise<string | null>;
  // takes the sibling methods' options for one call shape; it never waits on a hub render, so no timeout applies
  getZoneSnmpDefault(purpose: string, options?: SecretLookupOptions): Promise<DeviceSnmpCredentials | null>;
}

/**
 * The SNMP credentials a device is polled with. Its telemetry atom says whether it has a secret of its own;
 * one without reads the zone default, a single atom, so a default is never copied per device. A v3 secret wins
 * over a v2c one, since the hub deletes the superseded kind's atom only after the new one lands. A failed read
 * throws, so a caller retries instead of treating the device as having none.
 */
export async function resolveDeviceSnmpCredentials(
  source: DeviceSecretSource,
  deviceId: string,
  telemetry: Record<string, unknown> | null,
  options: SecretLookupOptions = {},
): Promise<DeviceSnmpCredentials | null> {
  const snmp = deviceSnmpSourceSchema.safeParse(telemetry);
  if (snmp.success && !snmp.data.snmp_own_secret) {
    return source.getZoneSnmpDefault(snmp.data.snmp_default_purpose, options);
  }
  // an atom without the fields predates them or is not SNMP-polled; asking for the device's own costs one miss
  const v3 = await source.getSnmpV3Secret(deviceId, options);
  if (v3 !== null) return { version: '3', v3 };
  const community = await source.getSnmpV2cCommunity(deviceId, options);
  return community === null ? null : { version: '2c', community };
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
    // `secretTimeoutS`: how long a lookup waits on a hub render of a missing secret (unset keeps the atom
    // fetcher's default). `onReadError: 'throw'` is for a caller that drops a device on null: a failed or
    // unanswered read then throws instead of reading as "this device has no credentials".
    private readonly options: { secretTimeoutS?: number; onReadError?: 'null' | 'throw' } = {},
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
      secret = await source.getBmcSecret(deviceId, BMC_SECRET_PURPOSE, BMC_SECRET_KIND, {
        jobId: this.jobId,
        timeoutS: this.options.secretTimeoutS,
        onUnanswered: this.options.onReadError,
      });
    } catch (error) {
      if (this.options.onReadError === 'throw') throw error;
      await logDebug(`bmc_creds_lookup: secret fetch failed for ${deviceId}: ${getErrorMessage(error)}`, {
        jobId: this.jobId,
      });
      return null;
    }
    if (secret === null || !secret.username || !secret.password) {
      return null;
    }

    const deviceData = await getCachedDeviceTelemetry(this.dataCache(), deviceId, this.jobId, this.options.onReadError);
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
