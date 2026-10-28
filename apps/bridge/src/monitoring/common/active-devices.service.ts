import net from 'node:net';

import { ipv4ToInt, isRecord } from '@repo/utils';

import { getErrorMessage } from '../../common/error-utils';
import { deviceDataPattern } from '../../common/redis/redis-keys';
import { logDebug } from '../../logger/logger.service';

export interface ActiveDevicesCache {
  scan(pattern: string, jobId?: string): Promise<string[]>;
  get(key: string, jobId?: string): Promise<string | null>;
}

export type DeviceDataBlob = Record<string, unknown>;

const DATA_KEY_TEMPLATE = (deviceId: string): string => `device:${deviceId}:data`;

export async function* iterActiveDeviceIds(
  cache: ActiveDevicesCache,
  jobId: string = '',
): AsyncGenerator<string, void, void> {
  let keys: string[];
  try {
    keys = await cache.scan(deviceDataPattern(), jobId);
  } catch (error) {
    await logDebug(`active_devices: scan() failed: ${getErrorMessage(error)}`, { jobId });
    return;
  }

  for (const key of keys) {
    const parts = key.split(':');
    if (parts.length >= 3 && parts[0] === 'device' && parts[parts.length - 1] === 'data') {
      const deviceId = parts.slice(1, -1).join(':');
      if (deviceId) {
        yield deviceId;
      }
    }
  }
}

export async function getCachedDeviceData(
  cache: ActiveDevicesCache,
  deviceId: string,
  jobId: string = '',
): Promise<DeviceDataBlob | null> {
  const key = DATA_KEY_TEMPLATE(deviceId);
  let raw: string | null;
  try {
    raw = await cache.get(key, jobId);
  } catch (error) {
    await logDebug(`active_devices: get(${key}) failed: ${getErrorMessage(error)}`, { jobId });
    return null;
  }
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as DeviceDataBlob;
  } catch (error) {
    await logDebug(`active_devices: malformed device data at ${key}: ${getErrorMessage(error)}`, { jobId });
    return null;
  }
}

export function extractBmcIp(deviceData: DeviceDataBlob): string | null {
  const interfaces = deviceData.interfaces;
  const list = Array.isArray(interfaces) ? interfaces : [];
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue;
    const iface = item as Record<string, unknown>;
    if (!iface.mgmt_only) continue;
    const address = firstIp(iface);
    if (address !== null) return address;
  }
  return null;
}

// ipmi -> the mgmt_only (BMC) interface; private/public -> a non-mgmt interface address in private
// or globally-routable space.
export const ADDRESS_FAMILY_IPMI = 'ipmi';
export const ADDRESS_FAMILY_PRIVATE = 'private';
export const ADDRESS_FAMILY_PUBLIC = 'public';
export const ADDRESS_FAMILIES = [ADDRESS_FAMILY_IPMI, ADDRESS_FAMILY_PRIVATE, ADDRESS_FAMILY_PUBLIC] as const;
export type AddressFamily = (typeof ADDRESS_FAMILIES)[number];

// RFC1918 + RFC6598 + loopback + link-local. Deliberately not dns-server's
// isPrivateIpv4, which omits the 100.64/10 CGNAT block this fleet uses.
const PRIVATE_V4_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x0a000000, 0x0affffff],
  [0x64400000, 0x647fffff],
  [0x7f000000, 0x7fffffff],
  [0xa9fe0000, 0xa9feffff],
  [0xac100000, 0xac1fffff],
  [0xc0a80000, 0xc0a8ffff],
];

// Never globally routable: this-network, multicast, and reserved/broadcast.
const NON_GLOBAL_V4_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x00000000, 0x00ffffff],
  [0xe0000000, 0xefffffff],
  [0xf0000000, 0xffffffff],
];

function inRanges(value: number, ranges: ReadonlyArray<readonly [number, number]>): boolean {
  return ranges.some(([lo, hi]) => value >= lo && value <= hi);
}

function isPrivateAddress(address: string): boolean {
  const v4 = ipv4ToInt(address);
  if (v4 !== null) return inRanges(v4, PRIVATE_V4_RANGES);
  if (net.isIP(address) !== 6) return false;
  const lower = address.toLowerCase();
  // fe80::/10 spans fe80..febf, so the nibble after `fe` is 8-b — `fe8` alone would be fe80::/12.
  return lower.startsWith('fc') || lower.startsWith('fd') || /^fe[89ab]/.test(lower) || lower === '::1';
}

function isGlobalAddress(address: string): boolean {
  const v4 = ipv4ToInt(address);
  if (v4 !== null) return !inRanges(v4, PRIVATE_V4_RANGES) && !inRanges(v4, NON_GLOBAL_V4_RANGES);
  return net.isIP(address) === 6 && !isPrivateAddress(address) && !address.toLowerCase().startsWith('ff');
}

function firstIp(iface: Record<string, unknown>): string | null {
  const ips = Array.isArray(iface.ip_addresses) ? iface.ip_addresses : [];
  for (const entry of ips) {
    if (!isRecord(entry)) continue;
    const address = entry.address;
    if (typeof address !== 'string' || address.length === 0) continue;
    const slash = address.indexOf('/');
    return slash === -1 ? address : address.slice(0, slash);
  }
  return null;
}

// First address matching `family`, or null. Private vs public comes from the address itself, not
// the prefix role — role data lives in NetBox, which is being retired.
export function extractAddress(deviceData: DeviceDataBlob | null, family: string): string | null {
  if (deviceData === null || !ADDRESS_FAMILIES.some((f) => f === family)) return null;
  if (family === ADDRESS_FAMILY_IPMI) return extractBmcIp(deviceData);

  const interfaces = Array.isArray(deviceData.interfaces) ? deviceData.interfaces : [];
  for (const item of interfaces) {
    if (!isRecord(item)) continue;
    if (item.mgmt_only === true) continue;
    const address = firstIp(item);
    if (address === null) continue;
    if (family === ADDRESS_FAMILY_PRIVATE && isPrivateAddress(address)) return address;
    if (family === ADDRESS_FAMILY_PUBLIC && isGlobalAddress(address)) return address;
  }
  return null;
}
