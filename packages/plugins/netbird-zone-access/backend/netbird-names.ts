import { slugify } from '@repo/utils';
import type { ZoneRow } from './hydraos-state.reader';

const LABEL_SLUGS = new Map([
  ['BMC Management', 'bmc'],
  ['OOB Management', 'oob'],
  ['Meters (PDUs, CDUs)', 'meters'],
  ['In-Band Management', 'inband'],
  ['Management', 'mgmt'],
  ['Common', 'common'],
]);

const JIT_NAME_PREFIX = 'Brokkr JIT ';

function labelSlug(label: string): string {
  return LABEL_SLUGS.get(label) ?? slugify(label);
}

function zoneKey(zone: Pick<ZoneRow, 'id' | 'uuidSuffix'>): string {
  return zone.uuidSuffix ?? zone.id;
}

function zoneLabel(zone: Pick<ZoneRow, 'id' | 'name' | 'uuidSuffix'>): string {
  return `(${zoneKey(zone)}) - ${zone.name}`;
}

export function zoneObjectNames(zone: Pick<ZoneRow, 'id' | 'name' | 'uuidSuffix'>) {
  const name = `Brokkr Zone ${zoneLabel(zone)}`;
  return { zoneGroup: name, network: name, policySupport: name } as const;
}

export function isJitGroupName(name: string): boolean {
  return name.startsWith(`${JIT_NAME_PREFIX}(`);
}

export function networkResourceName(zone: Pick<ZoneRow, 'id' | 'uuidSuffix'>, label: string, cidr: string): string {
  return `${zoneKey(zone)}-${labelSlug(label)}-${cidr}`;
}

export function legacyNetworkResourceName(zone: Pick<ZoneRow, 'id' | 'uuidSuffix'>, label: string): string {
  return `(${zoneKey(zone)}) ${label}`;
}

/** The name is data: it exists in live NetBird accounts and must not change. */
export function zctrlSetupKeyName(zone: Pick<ZoneRow, 'id' | 'name' | 'uuidSuffix'>, zctrlName: string): string {
  return `Brokkr Bridge ${zoneLabel(zone)} - ${zctrlName}`;
}

export function jitGrantName(
  zone: Pick<ZoneRow, 'id' | 'name' | 'uuidSuffix'>,
  requester: string,
  shortId: string,
): string {
  return `${JIT_NAME_PREFIX}${zoneLabel(zone)} - ${requester} - ${shortId}`;
}
