import { BOOT_CODE_LIST, BOOT_SEVERITIES } from '@repo/utils';
import { z } from 'zod';
import { BootTrailSchema, PxeMacSourceSchema } from './boot-trail';
import { DhcpModeSchema, IpamRoleSchema } from './ipam';

export const BootReadinessFindingSchema = z.object({
  code: z
    .enum(BOOT_CODE_LIST)
    .describe('Boot code from the shared registry; title, severity and remedy derive from it'),
  severity: z.enum(BOOT_SEVERITIES).describe('Severity copied from the registry, never restated'),
  message: z.string().describe('Producer text for this machine; the remedy comes from the registry'),
  source: z
    .enum(['hub-prefix', 'boot-trail', 'bridge-health'])
    .describe("Producer that raised the finding; 'bridge-health' reads the zone controller presence a zone reports"),
  prefixId: z
    .string()
    .uuid()
    .nullable()
    .describe('Prefix the finding is about, for the DHCP settings link; null for machine-only codes'),
});
export type BootReadinessFinding = z.infer<typeof BootReadinessFindingSchema>;

export const DeviceBootReadinessSchema = z.object({
  deviceId: z.string().uuid().describe('Device evaluated'),
  prefixId: z
    .string()
    .uuid()
    .nullable()
    .describe(
      'Prefix evaluated: the one that contains the data IP, else the zone PRIMARY prefix, which a device with no data MAC still gets; null when none',
    ),
  prefixSelection: z.enum(['containing', 'primary', 'none']).describe('How the prefix was chosen'),
  pxeMac: z.string().nullable().describe('Data MAC passed to the checks'),
  pxeInterface: z
    .string()
    .nullable()
    .describe('Name of the interface whose MAC is pxeMac; null when the device has none'),
  pxeMacSource: PxeMacSourceSchema,
  bmcAddress: z.string().nullable().describe('BMC IP passed to the split-identity check; null when none is recorded'),
  findings: z.array(BootReadinessFindingSchema).describe('Every check that did not pass, sorted by code'),
  evaluated: z
    .object({
      hubPrefix: z
        .boolean()
        .describe(
          'False when the prefix DHCP checks did not run: no prefix was selected or the device has no data MAC',
        ),
      bootTrail: z.boolean().describe('False when the zone controller Redis was unreadable'),
      bootedWithoutDhcp: z
        .boolean()
        .describe(
          'The last recorded boot reached the iPXE chain with no proxy-DHCP decision from this zone controller',
        ),
      gateway: z
        .boolean()
        .describe('False when the netplan dry-run did not run, so a DHCP fallback on a prefix with no DHCP is unknown'),
    })
    .describe(
      'Which producers answered and what the trail proved; an empty findings list means nothing only when every flag is true',
    ),
  trail: BootTrailSchema.describe('The trail the trail-derived findings came from'),
});
export type DeviceBootReadiness = z.infer<typeof DeviceBootReadinessSchema>;

export const ZoneControllerDhcpHealthSchema = z.object({
  instanceId: z.string().describe('Zone controller instance id from its presence hash'),
  online: z.boolean().describe('True while the presence hash is fresh'),
  isLeader: z.boolean().describe('True when the presence hash names this zone controller the zone leader'),
  dhcp: z
    .object({
      isLeader: z.boolean().describe('Whether this zone controller holds DHCP leadership'),
      hydrated: z.boolean().describe('Whether its lease state is hydrated from the lease store'),
      answering: z.boolean().describe('Whether it answers DHCP: leader and hydrated'),
      pxePortBound: z.boolean().describe('Whether it holds the proxy boot-service socket PROXY replies need'),
    })
    .nullable()
    .describe('The DHCP standby health the zone controller publishes; null when its presence hash predates the field'),
});
export type ZoneControllerDhcpHealth = z.infer<typeof ZoneControllerDhcpHealthSchema>;

/** @deprecated Use `ZoneControllerDhcpHealthSchema`. */
export const ZoneBridgeDhcpHealthSchema = ZoneControllerDhcpHealthSchema;
/** @deprecated Use `ZoneControllerDhcpHealth`. */
export type ZoneBridgeDhcpHealth = ZoneControllerDhcpHealth;

export const ZoneBootPrefixSchema = z.object({
  prefixId: z.string().uuid().describe('Prefix evaluated'),
  cidr: z.string().describe('The prefix in CIDR notation'),
  role: IpamRoleSchema.nullable().describe('IPAM role of the prefix; PRIMARY prefixes carry the gateway check'),
  dhcpMode: DhcpModeSchema.nullable().describe('DHCP mode of the prefix; null and OFF both serve no DHCP'),
  gatewayAddress: z
    .string()
    .nullable()
    .describe('Address of the gateway row the netplan renders as the default route; null when the prefix has none'),
});
export type ZoneBootPrefix = z.infer<typeof ZoneBootPrefixSchema>;

export const ZoneBootReadinessSchema = z.object({
  zoneId: z.string().uuid().describe('Zone evaluated'),
  ready: z.boolean().describe('True only when no finding carries error severity and every check in evaluated ran'),
  zoneServesDhcp: z
    .boolean()
    .nullable()
    .describe(
      'True when an online zone controller answers DHCP, false when none does, null when no online zone controller can say',
    ),
  bridges: z.array(ZoneControllerDhcpHealthSchema).describe('Every zone controller instance the zone presence lists'),
  prefixes: z.array(ZoneBootPrefixSchema).describe('The prefixes a network boot in this zone can land on'),
  findings: z.array(BootReadinessFindingSchema).describe('Every check that did not pass, sorted by code'),
  evaluated: z
    .object({
      bridgeHealth: z.boolean().describe('False when the zone controller presence could not be read'),
      gateway: z.boolean().describe('False when the zone has no PRIMARY prefix to run the gateway check on'),
      checkedAt: z.string().datetime().describe('Hub clock when the checks ran'),
    })
    .describe('Which checks ran; a check that did not run is reported here, never as a pass'),
});
export type ZoneBootReadiness = z.infer<typeof ZoneBootReadinessSchema>;
