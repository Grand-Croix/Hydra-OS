import { z } from 'zod';
import { IpAddressSummarySchema, VrfSummarySchema, ZoneSummarySchema } from './summaries';

// IPs are unique only within a VRF, so the address alone does not identify which one a device uses.
export const DevicePrimaryIpSchema = IpAddressSummarySchema.extend({
  vrf: VrfSummarySchema.nullable().describe('VRF the address belongs to; null for the global table'),
  zone: ZoneSummarySchema.nullable().describe('Zone of the VRF; null for the global table'),
}).strict();
export type DevicePrimaryIp = z.infer<typeof DevicePrimaryIpSchema>;

export const DevicePrimaryIpsSchema = z.object({
  primaryIp4: DevicePrimaryIpSchema.nullable().describe('Primary IPv4 address of the device; null when unset'),
  primaryIp6: DevicePrimaryIpSchema.nullable().describe('Primary IPv6 address of the device; null when unset'),
  oobIp: DevicePrimaryIpSchema.nullable().describe('Out-of-band (BMC) management address; null when unset'),
});
export type DevicePrimaryIps = z.infer<typeof DevicePrimaryIpsSchema>;

const slotId = (slot: string, rule: string) =>
  z
    .string()
    .uuid()
    .nullable()
    .optional()
    .describe(`${slot} IpAddress UUID; must be ${rule}. null clears the slot, omitted keeps it`);

export const SetDevicePrimaryIpsRequestSchema = z.object({
  primaryIp4Id: slotId('Primary IPv4', 'an IPv4 address on one of the device interfaces'),
  primaryIp6Id: slotId('Primary IPv6', 'an IPv6 address on one of the device interfaces'),
  oobIpId: slotId('Out-of-band', 'an address on one of the device interfaces'),
});
export type SetDevicePrimaryIpsRequest = z.infer<typeof SetDevicePrimaryIpsRequestSchema>;
