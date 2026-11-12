import { DeviceRole } from '@repo/database/enums';
import { z } from 'zod';
import { zodEnumFromPrisma } from './prisma-enum';

// Nested FK shape every read schema uses in place of a bare `xId`. See packages/api-client/README.md.
function nameSummary(entity: string) {
  return z
    .object({
      id: z.string().uuid().describe(`${entity} UUID`),
      name: z.string().describe(`${entity} display name`),
    })
    .strict();
}

export const nameSummarySchemas = {
  zone: nameSummary('Zone'),
  region: nameSummary('Region'),
  organization: nameSummary('Organization'),
  facility: nameSummary('Facility'),
  colocation: nameSummary('Colocation'),
  manufacturer: nameSummary('Manufacturer'),
  device: nameSummary('Device'),
  rackName: nameSummary('Rack'),
  interface: nameSummary('Interface'),
  consolePort: nameSummary('Console port'),
  consoleServerPort: nameSummary('Console server port'),
  powerPort: nameSummary('Power port'),
  powerOutlet: nameSummary('Power outlet'),
  frontPort: nameSummary('Front port'),
  rearPort: nameSummary('Rear port'),
  vlan: nameSummary('VLAN'),
  vrf: nameSummary('VRF'),
  vlanGroup: nameSummary('VLAN group'),
  provider: nameSummary('Provider'),
  providerNetwork: nameSummary('Provider network'),
  circuitType: nameSummary('Circuit type'),
  bgpPeerGroup: nameSummary('BGP peer group'),
  prefixList: nameSummary('BGP prefix list'),
  ipamRole: nameSummary('IPAM role'),
  rackRole: nameSummary('Rack role'),
  user: nameSummary('User'),
};

export const {
  zone: ZoneSummarySchema,
  region: RegionSummarySchema,
  organization: OrganizationSummarySchema,
  facility: FacilitySummarySchema,
  colocation: ColocationSummarySchema,
  manufacturer: ManufacturerSummarySchema,
  device: DeviceSummarySchema,
  rackName: RackNameSummarySchema,
  interface: InterfaceSummarySchema,
  consolePort: ConsolePortSummarySchema,
  consoleServerPort: ConsoleServerPortSummarySchema,
  powerPort: PowerPortSummarySchema,
  powerOutlet: PowerOutletSummarySchema,
  frontPort: FrontPortSummarySchema,
  rearPort: RearPortSummarySchema,
  vlan: VlanSummarySchema,
  vrf: VrfSummarySchema,
  vlanGroup: VlanGroupSummarySchema,
  provider: ProviderSummarySchema,
  providerNetwork: ProviderNetworkSummarySchema,
  circuitType: CircuitTypeSummarySchema,
  bgpPeerGroup: BgpPeerGroupSummarySchema,
  prefixList: PrefixListSummarySchema,
  ipamRole: IpamRoleSummarySchema,
  rackRole: RackRoleSummarySchema,
  user: UserSummarySchema,
} = nameSummarySchemas;

export const DeviceRoleSchema = zodEnumFromPrisma(DeviceRole).describe('Device role');

export const DeviceRoleCountSchema = z.object({
  role: DeviceRoleSchema.nullable().describe('Device role, or null for devices without one'),
  count: z.number().int().describe('Live devices with this role'),
});
export type DeviceRoleCount = z.infer<typeof DeviceRoleCountSchema>;

export const DeviceRoleSummarySchema = DeviceSummarySchema.extend({
  role: DeviceRoleSchema.nullable().describe('Device role, picks the role-specific detail page'),
});

export const TagSummarySchema = z
  .object({
    id: z.string().uuid().describe('Tag UUID'),
    name: z.string().describe('Tag display name'),
    slug: z
      .string()
      .nullable()
      .optional()
      .describe('URL-safe slug derived from the name; null for tags created without one, absent from older hubs'),
    color: z.string().nullable().describe('Tag color as hex, with or without the leading #; null when unset'),
  })
  .strict();

export const RackSummarySchema = z
  .object({
    id: z.string().uuid().describe('Rack UUID'),
    name: z.string().describe('Rack display name'),
    zone: ZoneSummarySchema.describe('Zone the rack stands in'),
  })
  .strict();

export const IpAddressSummarySchema = z
  .object({
    id: z.string().uuid().describe('IP address UUID'),
    address: z.string().describe('Address in CIDR notation, e.g. 10.0.0.1/24'),
  })
  .strict();

export const CableSummarySchema = z
  .object({
    id: z.string().uuid().describe('Cable UUID'),
    label: z.string().nullable().describe('Operator-assigned cable label, or null when unlabeled'),
  })
  .strict();

export const PrefixSummarySchema = z
  .object({
    id: z.string().uuid().describe('Prefix UUID'),
    prefix: z.string().describe('Network in CIDR notation, e.g. 10.0.0.0/24'),
  })
  .strict();

export const IpRangeSummarySchema = z
  .object({
    id: z.string().uuid().describe('IP range UUID'),
    start: z.string().describe('First address of the range (inclusive), without a mask'),
    end: z.string().describe('Last address of the range (inclusive), without a mask'),
  })
  .strict();

export const CircuitSummarySchema = z
  .object({
    id: z.string().uuid().describe('Circuit UUID'),
    cid: z.string().describe('Provider-assigned circuit ID'),
  })
  .strict();

export const AsnSummarySchema = z
  .object({
    id: z.string().uuid().describe('ASN record UUID'),
    asn: z.number().int().describe('Autonomous system number'),
  })
  .strict();

export const DeviceModelSummarySchema = z
  .object({
    id: z.string().uuid().describe('Device model UUID'),
    model: z.string().describe('Manufacturer model name, e.g. PowerEdge R760'),
  })
  .strict();

export type ZoneSummary = z.infer<typeof ZoneSummarySchema>;
export type RegionSummary = z.infer<typeof RegionSummarySchema>;
export type OrganizationSummary = z.infer<typeof OrganizationSummarySchema>;
export type FacilitySummary = z.infer<typeof FacilitySummarySchema>;
export type ColocationSummary = z.infer<typeof ColocationSummarySchema>;
export type ManufacturerSummary = z.infer<typeof ManufacturerSummarySchema>;
export type DeviceSummary = z.infer<typeof DeviceSummarySchema>;
export type RackNameSummary = z.infer<typeof RackNameSummarySchema>;
export type InterfaceSummary = z.infer<typeof InterfaceSummarySchema>;
export type ConsolePortSummary = z.infer<typeof ConsolePortSummarySchema>;
export type ConsoleServerPortSummary = z.infer<typeof ConsoleServerPortSummarySchema>;
export type PowerPortSummary = z.infer<typeof PowerPortSummarySchema>;
export type PowerOutletSummary = z.infer<typeof PowerOutletSummarySchema>;
export type FrontPortSummary = z.infer<typeof FrontPortSummarySchema>;
export type RearPortSummary = z.infer<typeof RearPortSummarySchema>;
export type VlanSummary = z.infer<typeof VlanSummarySchema>;
export type VrfSummary = z.infer<typeof VrfSummarySchema>;
export type VlanGroupSummary = z.infer<typeof VlanGroupSummarySchema>;
export type ProviderSummary = z.infer<typeof ProviderSummarySchema>;
export type ProviderNetworkSummary = z.infer<typeof ProviderNetworkSummarySchema>;
export type CircuitTypeSummary = z.infer<typeof CircuitTypeSummarySchema>;
export type BgpPeerGroupSummary = z.infer<typeof BgpPeerGroupSummarySchema>;
export type IpamRoleSummary = z.infer<typeof IpamRoleSummarySchema>;
export type IpRangeSummary = z.infer<typeof IpRangeSummarySchema>;
export type PrefixListSummary = z.infer<typeof PrefixListSummarySchema>;
export type DeviceRoleSummary = z.infer<typeof DeviceRoleSummarySchema>;
export type TagSummary = z.infer<typeof TagSummarySchema>;
export type RackSummary = z.infer<typeof RackSummarySchema>;
export type IpAddressSummary = z.infer<typeof IpAddressSummarySchema>;
export type CableSummary = z.infer<typeof CableSummarySchema>;
export type PrefixSummary = z.infer<typeof PrefixSummarySchema>;
export type CircuitSummary = z.infer<typeof CircuitSummarySchema>;
export type AsnSummary = z.infer<typeof AsnSummarySchema>;
export type DeviceModelSummary = z.infer<typeof DeviceModelSummarySchema>;
