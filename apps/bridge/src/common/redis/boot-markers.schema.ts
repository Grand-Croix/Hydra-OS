import {
  DISCOVERY_FLAVOR_REASONS,
  DISCOVERY_FLAVORS,
  isPxeOutcome,
  KERNEL_NETWORK_MODES,
  LIVE_OS_SLUGS,
  type TrailPxeOutcome,
  UNRECOGNIZED_PXE_OUTCOME,
} from '@repo/utils';
import { z } from 'zod';

import { CLIENT_LEASE_OUTCOMES, PXE_DECISION_MODES } from '../../dhcp/pxe-decision';

// one key per boot, kept a day so a wait step or an operator can still read what the last boot did
export const BOOT_MARKER_TTL_S = 86_400;
export const PENDING_DEVICE_TTL_S = 2592000;

const epochMs = z.number().int().nonnegative();

// what the chain script handed the machine; the hub reads these same fields as optional on ipxe:chain
export const bootHandoffSchema = z.object({
  flavor: z.enum(DISCOVERY_FLAVORS),
  flavorReason: z.enum(DISCOVERY_FLAVOR_REASONS),
  wantedFlavor: z.enum(DISCOVERY_FLAVORS).optional(),
  kernelNetwork: z.enum(KERNEL_NETWORK_MODES),
  kernelIp: z.string().nullable(),
  casperParams: z.number().int().nonnegative(),
  jobId: z.string().nullable(),
});
export type BootHandoff = z.infer<typeof bootHandoffSchema>;

export const ipxeChainMarkerSchema = z
  .object({
    atMs: epochMs,
    deviceId: z.string().nullable(),
  })
  .merge(bootHandoffSchema.partial());
export type IpxeChainMarker = z.infer<typeof ipxeChainMarkerSchema>;

export const ipxeGiveupMarkerSchema = z.object({
  atMs: epochMs,
  attempts: z.number().int().nonnegative(),
});
export type IpxeGiveupMarker = z.infer<typeof ipxeGiveupMarkerSchema>;

export const discoveryFetchMarkerSchema = z.object({
  atMs: epochMs,
  file: z.string(),
});
export type DiscoveryFetchMarker = z.infer<typeof discoveryFetchMarkerSchema>;

export const discoveryIsoMarkerSchema = z.object({ atMs: epochMs });
export type DiscoveryIsoMarker = z.infer<typeof discoveryIsoMarkerSchema>;

export const liveContactMarkerSchema = z.object({ atMs: epochMs });
export type LiveContactMarker = z.infer<typeof liveContactMarkerSchema>;

export const liveKernelIpMarkerSchema = z.object({
  atMs: epochMs,
  mac: z.string(),
});
export type LiveKernelIpMarker = z.infer<typeof liveKernelIpMarkerSchema>;

export const liveSessionMarkerSchema = z.object({
  atMs: epochMs,
  peerIp: z.string().nullable(),
});
export type LiveSessionMarker = z.infer<typeof liveSessionMarkerSchema>;

export const enrichLiveOsOverrideSchema = z.object({
  liveOs: z.enum(LIVE_OS_SLUGS),
  planId: z.string().min(1),
});
export type EnrichLiveOsOverride = z.infer<typeof enrichLiveOsOverrideSchema>;

// the identity fields of the discovery:pending hash the chain handler HSETs; the wait steps tie a host mac to a bmc through ipmi_ip
// or through the smbios system_uuid, which redfish reports in ComputerSystem.UUID
export const discoveryPendingHashSchema = z.object({
  mac: z.string().optional(),
  ip: z.string().optional(),
  ipmi_ip: z.string().optional(),
  ipmi_mac: z.string().optional(),
  system_uuid: z.string().optional(),
});
export type DiscoveryPendingHash = z.infer<typeof discoveryPendingHashSchema>;

// the dhcp:pxe hash as the engine HSETs it; a newer outcome reads as unrecognized, never as a request that did not happen
export const dhcpPxeDecisionHashSchema = z.object({
  outcome: z.string().transform((value): TrailPxeOutcome => (isPxeOutcome(value) ? value : UNRECOGNIZED_PXE_OUTCOME)),
  at: z.string().regex(/^\d+$/),
  mode: z.enum(PXE_DECISION_MODES).optional(),
});
export type DhcpPxeDecisionHash = z.infer<typeof dhcpPxeDecisionHashSchema>;

// the dhcp:client marker the engine writes for the latest non-pxe lease; `at` is epoch ms
export const dhcpClientLeaseMarkerSchema = z.object({
  at: epochMs,
  outcome: z.enum(CLIENT_LEASE_OUTCOMES),
  mode: z.enum(PXE_DECISION_MODES),
  ip: z.string(),
});
export type DhcpClientLeaseMarker = z.infer<typeof dhcpClientLeaseMarkerSchema>;
