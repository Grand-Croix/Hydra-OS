import {
  DISCOVERY_FLAVOR_REASONS,
  DISCOVERY_FLAVORS,
  isPxeOutcome,
  KERNEL_NETWORK_MODES,
  TRAIL_PXE_OUTCOMES,
  type TrailPxeOutcome,
  UNRECOGNIZED_PXE_OUTCOME,
} from '@repo/utils';
import { z } from 'zod';
import { DhcpModeSchema } from './ipam';

export const PxeOutcomeSchema = z
  .enum(TRAIL_PXE_OUTCOMES)
  .describe(
    "Last DHCP decision the zone controller recorded for the PXE MAC; 'unrecognized' when it wrote a value this hub does not know",
  );
export type { TrailPxeOutcome };

export const PxeDecisionHashSchema = z.object({
  // a newer zone controller's outcome must read as unrecognized, never as a request that did not happen
  outcome: z
    .string()
    .transform((value): TrailPxeOutcome => (isPxeOutcome(value) ? value : UNRECOGNIZED_PXE_OUTCOME))
    .describe('The decision as the zone controller wrote it, mapped to unrecognized when this hub does not know it'),
  at: z.string().regex(/^\d+$/).describe('Epoch milliseconds as a string, the form the zone controller HSETs'),
  mode: DhcpModeSchema.exclude(['OFF'])
    .optional()
    .describe('DHCP mode of the subnet that decided; absent from a zone controller that predates the field'),
});

export const ChainHitValueSchema = z.object({
  atMs: z.number().int().nonnegative().describe('Epoch milliseconds when the machine fetched the iPXE chain script'),
  deviceId: z.string().nullable().describe('Device the zone controller matched the MAC to; null when it knew none'),
  flavor: z
    .enum(DISCOVERY_FLAVORS)
    .optional()
    .describe(
      'Discovery image flavor the chain script booted; absent from a zone controller that predates the handoff record',
    ),
  flavorReason: z
    .enum(DISCOVERY_FLAVOR_REASONS)
    .optional()
    .describe(
      "Why that flavor: the live OS setting that chose it ('server', 'commission', 'zone', 'platform' or 'default'), 'placeholder' for a device the zone controller did not know, 'single-flavor' when the zone controller syncs one image, 'enrich-override' for an enrich boot; 'tag' and 'zone-tag' come from a zone controller that predates live OS",
    ),
  kernelNetwork: z
    .enum(KERNEL_NETWORK_MODES)
    .optional()
    .describe(
      "How the kernel command line configured the network: 'static' from IPAM, 'dhcp-fallback' when the prefix had no gateway, 'dhcp' when the prefix serves DHCP",
    ),
  kernelIp: z
    .string()
    .nullable()
    .optional()
    .describe('Address the kernel command line assigned; null when the kernel used DHCP'),
  casperParams: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe('Count of casper network parameters the chain script passed'),
  jobId: z
    .string()
    .nullable()
    .optional()
    .describe('Lifecycle job the chain script was rendered for; null when the boot was not job-driven'),
});

const markerAtMs = z.number().int().nonnegative();
const markerAtMsNullable = markerAtMs.nullable();

export const IpxeGiveUpValueSchema = z.object({
  atMs: markerAtMs.describe('Epoch milliseconds when iPXE stopped retrying the chain fetch'),
  attempts: z.number().int().nonnegative().describe('Chain fetch attempts iPXE reported before giving up'),
});

export const DiscoveryFetchValueSchema = z.object({
  atMs: markerAtMs.describe('Epoch milliseconds of the first kernel or initrd download for the MAC'),
  file: z.string().describe('The boot file that download asked for'),
});

/** The ISO and live-contact markers carry only a time. */
export const MarkerAtValueSchema = z.object({
  atMs: markerAtMs.describe('Epoch milliseconds when the zone controller recorded the event'),
});

export const BootHandoffSchema = z.object({
  flavor: z
    .enum(DISCOVERY_FLAVORS)
    .nullable()
    .describe('Discovery image flavor the chain script booted; null until the chain marker carries it'),
  flavorReason: z
    .enum(DISCOVERY_FLAVOR_REASONS)
    .nullable()
    .describe('Why that flavor was chosen; null until the chain marker carries it'),
  kernelNetwork: z
    .enum(KERNEL_NETWORK_MODES)
    .nullable()
    .describe("How the kernel command line configured the network; 'dhcp-fallback' names a prefix with no gateway"),
  kernelIp: z
    .string()
    .nullable()
    .describe(
      'Address the kernel command line assigned; null when the kernel used DHCP or the marker predates the field',
    ),
  imagesFetchedAt: markerAtMsNullable.describe(
    'Epoch milliseconds of the first kernel or initrd download for the PXE MAC; null when none in 24 hours',
  ),
  isoFetchedAt: markerAtMsNullable.describe(
    'Epoch milliseconds of the first discovery ISO download for the device; null when none in 24 hours',
  ),
  liveContactAt: markerAtMsNullable.describe(
    'Epoch milliseconds when the live OS first reached the zone controller from the kernel address; null when never',
  ),
  chainGaveUpAt: markerAtMsNullable.describe(
    'Epoch milliseconds when iPXE gave up fetching the chain script; null when it never gave up',
  ),
});
export type BootHandoff = z.infer<typeof BootHandoffSchema>;

/** The handoff of a trail that recorded nothing past the chain, or could not be read. */
export const EMPTY_BOOT_HANDOFF: BootHandoff = {
  flavor: null,
  flavorReason: null,
  kernelNetwork: null,
  kernelIp: null,
  imagesFetchedAt: null,
  isoFetchedAt: null,
  liveContactAt: null,
  chainGaveUpAt: null,
};

export const BootTrailSchema = z.object({
  pxe: z
    .object({ outcome: PxeOutcomeSchema, atMs: z.number().int().describe('Epoch milliseconds of the decision') })
    .nullable()
    .describe('Null when no PXE request reached the zone controller inside the 7-day record window'),
  chainReached: z
    .boolean()
    .nullable()
    .describe(
      'True when iPXE from this MAC fetched the chain script; null when the zone controller Redis could not be read',
    ),
  chainAtMs: z
    .number()
    .int()
    .nullable()
    .describe(
      'Epoch milliseconds of the last chain hit; null when only the 30-day discovery marker proves the hit, or when unreadable',
    ),
  chainDeviceMismatch: z
    .boolean()
    .describe('True when the recorded chain hit names a different device id than this one'),
  readError: z
    .string()
    .nullable()
    .describe(
      'Set when Redis could not be read or the PXE decision hash did not parse; chainReached and pxe are then unknown, not false',
    ),
  handoff: BootHandoffSchema.describe(
    'What the zone controller recorded after the chain fetch; every field is null when the marker is absent or unreadable',
  ),
});
export type BootTrail = z.infer<typeof BootTrailSchema>;

export const BootExpectedSchema = z.object({
  expected: z.boolean().describe('True while the hub expects this machine to network-boot'),
  since: z
    .string()
    .datetime()
    .nullable()
    .describe('When the expectation started: the job createdAt or the status change; null when not expected'),
  reason: z
    .enum(['provisioning-status', 'active-job', 'none'])
    .describe(
      "'provisioning-status' when lifecycleStatus is PROVISIONING; 'active-job' when a non-terminal provision, reprovision or deprovision job exists; 'none' otherwise",
    ),
});
export type BootExpected = z.infer<typeof BootExpectedSchema>;

export const PxeMacSourceSchema = z
  .enum(['marker', 'address', 'name-order'])
  .nullable()
  .describe(
    "Why that interface: 'marker' when the zone controller recorded a boot for it, 'address' when it holds an IP, 'name-order' as the last resort",
  );

export const DeviceBootTrailSchema = z.object({
  deviceId: z.string().uuid().describe('Device the trail was read for'),
  pxeMac: z
    .string()
    .nullable()
    .describe('Canonical data-interface MAC used as the PXE MAC; null when the device has none'),
  pxeInterface: z
    .string()
    .nullable()
    .describe('Name of the interface whose MAC is pxeMac; null when the device has none'),
  pxeMacSource: PxeMacSourceSchema,
  candidateMacs: z.array(z.string()).describe('Other live non-management MACs on the device, in interface-name order'),
  zoneId: z.string().uuid().nullable().describe('Zone whose zone controller Redis was read'),
  trail: BootTrailSchema,
  bootExpected: BootExpectedSchema.describe(
    'Drives whether silence is a finding. Outside an expected boot, a missing PXE request is plain text, not PXE-111',
  ),
  readAt: z.string().datetime().describe('Hub clock at read time'),
});
export type DeviceBootTrail = z.infer<typeof DeviceBootTrailSchema>;
