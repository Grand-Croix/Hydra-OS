import type { DcimInterface, DcimInterfaceType } from '@repo/api-client';

const SPECIAL_TYPES: Record<string, string> = { IPMI_BMC: 'BMC', BOND: 'Bond', VIRTUAL: 'Virtual' };

/** Speed class the way the DC team says it: `400G`, `IB NDR`, `BMC`. */
function typeLabel(type: DcimInterfaceType): string {
  if (type in SPECIAL_TYPES) return SPECIAL_TYPES[type];
  if (type.startsWith('ETHERNET_')) return type.slice('ETHERNET_'.length);
  return type.replace('INFINIBAND_', 'IB ');
}

export function interfaceTypeLabel(type: DcimInterfaceType | null): string | null {
  return type ? typeLabel(type) : null;
}

export function isConnected(iface: Pick<DcimInterface, 'markConnected' | 'connectedEndpoint'>): boolean {
  return iface.markConnected || iface.connectedEndpoint !== null;
}
