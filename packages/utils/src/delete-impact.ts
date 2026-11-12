export const DELETE_IMPACT_RECORD_TYPES = [
  'cable',
  'front-port',
  'ip-address',
  'prefix',
  'vlan',
  'ip-range',
  'gateway',
] as const;
export type DeleteImpactRecordType = (typeof DELETE_IMPACT_RECORD_TYPES)[number];

export interface DeleteImpactItem {
  recordType: DeleteImpactRecordType;
  count: number;
  permission: string;
}

const NOUNS: Record<DeleteImpactRecordType, readonly [string, string]> = {
  cable: ['cable', 'cables'],
  'front-port': ['front port', 'front ports'],
  'ip-address': ['IP address', 'IP addresses'],
  prefix: ['prefix', 'prefixes'],
  vlan: ['VLAN', 'VLANs'],
  'ip-range': ['IP range', 'IP ranges'],
  gateway: ['gateway', 'gateways'],
};

/** `1 cable`, `3 IP addresses`. */
export function deleteImpactLabel({ recordType, count }: Pick<DeleteImpactItem, 'recordType' | 'count'>): string {
  const [one, many] = NOUNS[recordType];
  return `${count} ${count === 1 ? one : many}`;
}

/** `1 prefix, 2 VLANs and 1 IP range`; null when nothing is counted. */
export function describeDeleteImpact(
  items: ReadonlyArray<Pick<DeleteImpactItem, 'recordType' | 'count'>>,
): string | null {
  const parts = items.filter((item) => item.count > 0).map(deleteImpactLabel);
  const last = parts.pop();
  if (last === undefined) return null;
  return parts.length === 0 ? last : `${parts.join(', ')} and ${last}`;
}

/** Why a forced delete stops: the cascade would reach records another organization owns. Null when none do. */
export function crossOrganizationRefusal(
  subject: string,
  foreign: ReadonlyArray<Pick<DeleteImpactItem, 'recordType' | 'count'>>,
): string | null {
  const held = describeDeleteImpact(foreign);
  return held
    ? `${subject} is tied to ${held} another organization owns, so it cannot be force-deleted. Ask an operator to detach them first.`
    : null;
}
