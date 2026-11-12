// Proves a whitespace-only SNMP community is rejected on the zone and device write paths, and that an accepted
// community is sealed exactly as entered. Harnesses mirror how each contract composes the shared refine.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  DeviceSecretKindSchema,
  refineDeviceSecretMaterial,
  refineZoneSecretMaterial,
  StoredDeviceSecretPurposeSchema,
  ZoneSecretPurposeSchema,
} from '../device-secrets';

const ZoneWriteSchema = z
  .object({ purpose: ZoneSecretPurposeSchema, secret: z.record(z.string()) })
  .superRefine(refineZoneSecretMaterial);

const DeviceWriteSchema = z
  .object({ purpose: StoredDeviceSecretPurposeSchema, kind: DeviceSecretKindSchema, secret: z.record(z.string()) })
  .superRefine(refineDeviceSecretMaterial);

const zoneBody = (community: string) => ({ purpose: 'SNMP_DEFAULT', secret: { community } });
const deviceBody = (community: string) => ({ purpose: 'SNMP', kind: 'SNMP_V2C', secret: { community } });

const issues = (schema: z.ZodTypeAny, body: unknown) => {
  const result = schema.safeParse(body);
  return result.success
    ? []
    : result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
};

const BLANK_ISSUE = { path: 'secret.community', message: 'SNMP community must not be blank' };
const WHITESPACE_ONLY = ['   ', '\t', '\n', ' \t\n '];

describe('whitespace-only SNMP community', () => {
  it.each(WHITESPACE_ONLY)('is rejected for a zone SNMP_DEFAULT secret: %j', (community) => {
    expect(issues(ZoneWriteSchema, zoneBody(community))).toEqual([BLANK_ISSUE]);
  });

  it.each(WHITESPACE_ONLY)('is rejected for a device SNMP_V2C secret: %j', (community) => {
    expect(issues(DeviceWriteSchema, deviceBody(community))).toEqual([BLANK_ISSUE]);
  });

  it('is reported without echoing the value back', () => {
    expect(issues(ZoneWriteSchema, zoneBody(' '.repeat(16)))).toEqual([BLANK_ISSUE]);
    expect(issues(DeviceWriteSchema, deviceBody(' '.repeat(16)))).toEqual([BLANK_ISSUE]);
  });

  it('still reports the empty community as a length failure only', () => {
    const emptyIssue = { path: 'secret.community', message: 'String must contain at least 1 character(s)' };
    expect(issues(ZoneWriteSchema, zoneBody(''))).toEqual([emptyIssue]);
    expect(issues(DeviceWriteSchema, deviceBody(''))).toEqual([emptyIssue]);
  });
});

describe('a community with surrounding whitespace', () => {
  it('is accepted and kept byte-for-byte on the zone path', () => {
    expect(ZoneWriteSchema.parse(zoneBody(' c '))).toEqual({ purpose: 'SNMP_DEFAULT', secret: { community: ' c ' } });
  });

  it('is accepted and kept byte-for-byte on the device path', () => {
    expect(DeviceWriteSchema.parse(deviceBody(' c '))).toEqual({
      purpose: 'SNMP',
      kind: 'SNMP_V2C',
      secret: { community: ' c ' },
    });
  });
});
