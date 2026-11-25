import { getErrorMessage } from '../../common/error-utils';
import { deviceTelemetryPattern } from '../../common/redis/redis-keys';
import { logDebug } from '../../logger/logger.service';

export interface ActiveDevicesCache {
  scan(pattern: string, jobId?: string): Promise<string[]>;
  get(key: string, jobId?: string): Promise<string | null>;
}

export type DeviceTelemetryBlob = Record<string, unknown>;

const TELEMETRY_KEY_TEMPLATE = (deviceId: string): string => `device:${deviceId}:telemetry`;

export async function* iterActiveDeviceIds(
  cache: ActiveDevicesCache,
  jobId: string = '',
): AsyncGenerator<string, void, void> {
  // a failed scan throws: an empty result would read as every device having left the zone
  const keys = await cache.scan(deviceTelemetryPattern(), jobId);

  for (const key of keys) {
    const parts = key.split(':');
    if (parts.length >= 3 && parts[0] === 'device' && parts[parts.length - 1] === 'telemetry') {
      const deviceId = parts.slice(1, -1).join(':');
      if (deviceId) {
        yield deviceId;
      }
    }
  }
}

export async function getCachedDeviceTelemetry(
  cache: ActiveDevicesCache,
  deviceId: string,
  jobId: string = '',
  onReadError: 'null' | 'throw' = 'null',
): Promise<DeviceTelemetryBlob | null> {
  const key = TELEMETRY_KEY_TEMPLATE(deviceId);
  let raw: string | null;
  try {
    raw = await cache.get(key, jobId);
  } catch (error) {
    // null means the hub removed the atom, so a caller that drops devices on null asks for the throw
    if (onReadError === 'throw') throw error;
    await logDebug(`active_devices: get(${key}) failed: ${getErrorMessage(error)}`, { jobId });
    return null;
  }
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as DeviceTelemetryBlob;
  } catch (error) {
    await logDebug(`active_devices: malformed device data at ${key}: ${getErrorMessage(error)}`, { jobId });
    return null;
  }
}

export const ADDRESS_FAMILY_IPMI = 'ipmi';
export const ADDRESS_FAMILY_PRIVATE = 'private';
export const ADDRESS_FAMILY_PUBLIC = 'public';
export const ADDRESS_FAMILIES = [ADDRESS_FAMILY_IPMI, ADDRESS_FAMILY_PRIVATE, ADDRESS_FAMILY_PUBLIC] as const;
export type AddressFamily = (typeof ADDRESS_FAMILIES)[number];

// the hub picks each address (zone network type, nat mapping, lifecycle); the zone controller only
// reads it
const ADDRESS_KEYS: Record<AddressFamily, string> = {
  [ADDRESS_FAMILY_IPMI]: 'bmc_ip',
  [ADDRESS_FAMILY_PRIVATE]: 'private_ip',
  [ADDRESS_FAMILY_PUBLIC]: 'public_ip',
};

export function extractAddress(deviceData: DeviceTelemetryBlob | null, family: string): string | null {
  const known = ADDRESS_FAMILIES.find((f) => f === family);
  if (deviceData === null || known === undefined) return null;
  const address = deviceData[ADDRESS_KEYS[known]];
  return typeof address === 'string' && address !== '' ? address : null;
}

export function extractBmcIp(deviceData: DeviceTelemetryBlob): string | null {
  return extractAddress(deviceData, ADDRESS_FAMILY_IPMI);
}
