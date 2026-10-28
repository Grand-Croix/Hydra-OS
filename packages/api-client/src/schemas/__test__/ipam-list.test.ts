import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { AsnListQuerySchema, AsnListResponseSchema } from '../asn';
import { GatewayListQuerySchema, GatewayListResponseSchema } from '../gateways';
import {
  IpAddressListQuerySchema,
  IpAddressListResponseSchema,
  IpRangeListQuerySchema,
  IpRangeListResponseSchema,
  VlanListQuerySchema,
  VlanListResponseSchema,
  VrfListQuerySchema,
  VrfListResponseSchema,
} from '../ipam';
import { IpamPrefixVlanRoleListQuerySchema, IpamPrefixVlanRoleListResponseSchema } from '../ipam-roles';
import { VlanGroupListQuerySchema, VlanGroupListResponseSchema } from '../vlan-groups';

const UUID = '11111111-1111-4111-8111-111111111111';
const emptyPage = { data: [], meta: { page: 1, pageSize: 50, totalItems: 0, totalPages: 0 } };

const lists: Array<[string, z.ZodTypeAny, z.ZodTypeAny, string[]]> = [
  ['ASN', AsnListQuerySchema, AsnListResponseSchema, []],
  ['gateway', GatewayListQuerySchema, GatewayListResponseSchema, ['vrfId', 'prefixId']],
  ['VLAN group', VlanGroupListQuerySchema, VlanGroupListResponseSchema, ['zoneId']],
  ['IPAM role', IpamPrefixVlanRoleListQuerySchema, IpamPrefixVlanRoleListResponseSchema, []],
  ['VRF', VrfListQuerySchema, VrfListResponseSchema, []],
  ['IP address', IpAddressListQuerySchema, IpAddressListResponseSchema, ['vrfId']],
  ['VLAN', VlanListQuerySchema, VlanListResponseSchema, ['vrfId']],
  ['IP range', IpRangeListQuerySchema, IpRangeListResponseSchema, ['prefixId', 'vrfId']],
];

describe.each(lists)('%s list schemas', (_name, query, response, uuidFilters) => {
  it('defaults to the first page and accepts a search string', () => {
    expect(query.parse({})).toEqual({ page: 1 });
    expect(query.parse({ search: '65001' }).search).toBe('65001');
  });

  it.each(uuidFilters)('accepts a uuid %s and rejects anything else', (filter) => {
    expect(query.safeParse({ [filter]: UUID }).success).toBe(true);
    expect(query.safeParse({ [filter]: 'not-a-uuid' }).success).toBe(false);
  });

  it('answers with the paginated envelope, never a bare array', () => {
    expect(response.safeParse(emptyPage).success).toBe(true);
    expect(response.safeParse([]).success).toBe(false);
  });
});

describe('IPAM list status filters', () => {
  it.each([
    ['IP address', IpAddressListQuerySchema],
    ['VLAN', VlanListQuerySchema],
    ['IP range', IpRangeListQuerySchema],
  ])('rejects an unknown %s status', (_name, query) => {
    expect(query.safeParse({ status: 'NOT_A_STATUS' }).success).toBe(false);
  });
});
