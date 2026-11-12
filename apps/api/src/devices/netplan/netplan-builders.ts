import { Logger } from '@nestjs/common';
import { canonicalMac } from '@repo/utils';
import type { DeviceWithRelations } from '../device-context/device-context.types';
import { isEligibleInterface } from './netplan-planner';

type DeviceInterface = DeviceWithRelations['interfaces'][number];

const logger = new Logger('NetplanBuilders');

// the ethernets block matches on MAC, so an address held by a MAC-less row reaches no NIC
export function misattributedAddresses(interfaces: DeviceInterface[]): string[] {
  return addressedEligible(interfaces)
    .filter((i) => !i.macAddress)
    .map((i) => i.name);
}

// every addressed row lacks a MAC, so the rendered ethernets block would carry no address at all
export function addressesReachNoNic(interfaces: DeviceInterface[]): boolean {
  const addressed = addressedEligible(interfaces);
  return addressed.length > 0 && addressed.every((i) => !i.macAddress);
}

function addressedEligible(interfaces: DeviceInterface[]): DeviceInterface[] {
  return interfaces.filter((i) => isEligibleInterface(i) && i.ipAddresses.length > 0);
}

// legacy rows can share a mac; netplan keys ethernets by name, so a duplicate renames the nic twice.
// first in the given order wins, except anchored names, which the bonds and vlans blocks reference
export function dedupeByMac<T extends { name: string }>(
  deviceId: string,
  ordered: readonly T[],
  macOf: (item: T) => string | null,
  anchored: ReadonlySet<string>,
): T[] {
  const holderByMac = new Map<string, string>();
  const dropped: string[] = [];
  const kept: T[] = [];
  for (const item of ordered) {
    const raw = macOf(item)?.trim();
    const mac = raw ? (canonicalMac(raw) ?? raw) : null;
    const holder = mac ? holderByMac.get(mac) : undefined;
    if (holder !== undefined && !anchored.has(item.name)) {
      dropped.push(`${item.name} (${mac} already on ${holder})`);
      continue;
    }
    if (mac && holder === undefined) holderByMac.set(mac, item.name);
    kept.push(item);
  }
  if (dropped.length > 0) {
    logger.warn(`Device ${deviceId}: dropped duplicate-MAC interfaces from netplan ethernets: ${dropped.join(', ')}`);
  }
  return kept;
}

// ordering for dedupeByMac: the eligibility guards count a duplicate's addresses, so the address-bearing
// twin must survive; ties break by name so the survivor is deterministic, and each caller re-sorts for emission
export function preferConfigured<T extends { name: string }>(hasIp: (item: T) => boolean): (a: T, b: T) => number {
  return (a, b) => {
    const aHasIp = hasIp(a);
    if (aHasIp !== hasIp(b)) return aHasIp ? -1 : 1;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  };
}
