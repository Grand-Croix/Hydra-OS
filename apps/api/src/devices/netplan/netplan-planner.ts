import { InterfaceType } from '@repo/database';
import type { DeviceContext, DeviceWithRelations } from '../device-context/device-context.types';

type DeviceInterface = DeviceWithRelations['interfaces'][number];
type InterfaceEligibilityFields = Pick<DeviceInterface, 'name' | 'type'>;

export interface AdditionalRoute {
  to: string;
  via: string;
  metric: number;
}

const EXCLUDED_NAME_LOWER = new Set(['wt0', 'ipmi']);

// skips wt0/ipmi by name and virtual interfaces
export function isEligibleInterface(iface: InterfaceEligibilityFields): boolean {
  return !EXCLUDED_NAME_LOWER.has(iface.name.toLowerCase()) && iface.type !== InterfaceType.VIRTUAL;
}

const PUBLIC_NAMESERVERS = ['1.1.1.1', '8.8.8.8'];

// Hydra OS Live reaches zone controllers through the /etc/hosts its initrd ships with, so nameservers never need to be zone controllers
export function zoneNameservers(ctx: DeviceContext): string[] {
  const resolvers = ctx.device.zone?.dnsUpstreamResolvers ?? [];
  return resolvers.length > 0 ? resolvers : PUBLIC_NAMESERVERS;
}

// ---------------------------------------------------------------------------
// Address utilities
// ---------------------------------------------------------------------------

export function stripMask(addressWithMask: string): string {
  const idx = addressWithMask.indexOf('/');
  return idx === -1 ? addressWithMask : addressWithMask.slice(0, idx);
}

export function extractMask(cidr: string): string {
  const idx = cidr.indexOf('/');
  return idx === -1 ? '' : cidr.slice(idx + 1);
}

/**
 * True iff `addressWithMask` is an IPv4 address. Hydra OS does not support
 * IPv6 in netplan rendering — the DeviceContextBuilder filters IPv6 at the
 * SQL boundary, but this helper provides defense in depth for any IPv6 IP
 * that somehow reaches the planner.
 */
export function isIpv4(addressWithMask: string): boolean {
  const host = stripMask(addressWithMask);
  return !host.includes(':');
}
