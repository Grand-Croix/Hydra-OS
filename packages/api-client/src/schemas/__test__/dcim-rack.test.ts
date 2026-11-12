import { describe, expect, it } from 'vitest';
import {
  CreateDcimRackAssignmentRequestSchema,
  CreateDcimRackRequestSchema,
  DcimRackDetailSchema,
  DcimRackListQuerySchema,
  DcimRackSchema,
  UpdateDcimRackAssignmentRequestSchema,
  UpdateDcimRackRequestSchema,
} from '../dcim';
import { RackElevationSchema } from '../elevations';

const ROLE = { id: '22222222-2222-2222-2222-222222222222', name: 'Compute' };
const ZONE = { id: '33333333-3333-3333-3333-333333333333', name: 'zone-a' };
const REGION = { id: '55555555-5555-5555-5555-555555555555', name: 'US West' };
const DEVICE = { id: '66666666-6666-6666-6666-666666666666', name: 'pdu-a', role: 'PDU' };
const TAG = { id: '44444444-4444-4444-4444-444444444444', name: 'gpu', slug: 'gpu', color: null };

const rack = {
  id: '11111111-1111-1111-1111-111111111111',
  name: 'R01',
  facilityId: 'DC1-R01',
  status: 'ACTIVE',
  roleId: ROLE.id,
  role: ROLE,
  heightU: 42,
  startingUnit: 1,
  description: null,
  serial: null,
  assetTag: null,
  zoneId: ZONE.id,
  zone: { ...ZONE, region: REGION },
  organizationId: null,
  organization: null,
  deviceCount: 3,
  usedU: 21,
  utilizationPct: 50,
  tags: [TAG],
  createdAt: '2026-10-09T00:00:00Z',
  updatedAt: '2026-10-09T00:00:00Z',
};

describe('DcimRackSchema', () => {
  it('accepts the rack role as a catalog summary or null', () => {
    expect(DcimRackSchema.safeParse(rack).success).toBe(true);
    expect(DcimRackSchema.safeParse({ ...rack, roleId: null, role: null }).success).toBe(true);
  });

  it('rejects the legacy rack role enum string', () => {
    expect(DcimRackSchema.safeParse({ ...rack, role: 'COMPUTE' }).success).toBe(false);
  });

  it('requires the facility id and tags', () => {
    const { facilityId: _facilityId, ...withoutFacilityId } = rack;
    const { tags: _tags, ...withoutTags } = rack;
    expect(DcimRackSchema.safeParse(withoutFacilityId).success).toBe(false);
    expect(DcimRackSchema.safeParse(withoutTags).success).toBe(false);
  });

  it('nests the region under the zone, or null when the zone has none', () => {
    expect(DcimRackSchema.safeParse({ ...rack, zone: { ...ZONE, region: null } }).success).toBe(true);
    expect(DcimRackSchema.safeParse({ ...rack, zone: ZONE }).success).toBe(false);
  });

  it('requires the occupancy figures', () => {
    const { utilizationPct: _utilizationPct, ...withoutUtilization } = rack;
    expect(DcimRackSchema.safeParse(withoutUtilization).success).toBe(false);
  });
});

describe('DcimRackDetailSchema', () => {
  const sibling = { id: '77777777-7777-7777-7777-777777777777', name: 'R02', zone: ZONE };

  it('carries the zone siblings and the unracked counts per role', () => {
    const detail = {
      ...rack,
      siblings: { prev: null, next: sibling },
      unrackedInZone: [
        { role: 'PDU', count: 4 },
        { role: null, count: 1 },
      ],
    };
    expect(DcimRackDetailSchema.safeParse(detail).success).toBe(true);
    expect(DcimRackDetailSchema.safeParse({ ...detail, siblings: { prev: null } }).success).toBe(false);
  });
});

describe('RackElevationSchema', () => {
  it('lists unit rows and the 0U strip', () => {
    const elevation = {
      units: [{ unit: 1, face: 'FRONT', occupied: false, device: null }],
      zeroU: [{ ...DEVICE, face: 'REAR' }],
    };
    expect(RackElevationSchema.safeParse(elevation).success).toBe(true);
    expect(RackElevationSchema.safeParse(elevation.units).success).toBe(false);
  });
});

describe('CreateDcimRackAssignmentRequestSchema', () => {
  const assign = { rackId: rack.id, deviceId: DEVICE.id };

  it('accepts a 0U placement without a position', () => {
    expect(CreateDcimRackAssignmentRequestSchema.safeParse(assign).success).toBe(true);
    expect(CreateDcimRackAssignmentRequestSchema.safeParse({ ...assign, position: null, heightU: 0 }).success).toBe(
      true,
    );
  });

  it('accepts half units and rejects other fractions or non-positive positions', () => {
    expect(CreateDcimRackAssignmentRequestSchema.safeParse({ ...assign, position: 10.5 }).success).toBe(true);
    expect(CreateDcimRackAssignmentRequestSchema.safeParse({ ...assign, position: 10.25 }).success).toBe(false);
    expect(CreateDcimRackAssignmentRequestSchema.safeParse({ ...assign, position: 0 }).success).toBe(false);
  });
});

describe('UpdateDcimRackAssignmentRequestSchema', () => {
  it('clears the position with null', () => {
    expect(UpdateDcimRackAssignmentRequestSchema.safeParse({ position: null }).success).toBe(true);
  });

  it('rejects an unknown face', () => {
    expect(UpdateDcimRackAssignmentRequestSchema.safeParse({ face: 'SIDE' }).success).toBe(false);
  });
});

describe('CreateDcimRackRequestSchema', () => {
  const create = { name: 'R01', zoneId: ZONE.id };

  it('accepts a rack role uuid and a facility id', () => {
    expect(CreateDcimRackRequestSchema.safeParse({ ...create, roleId: ROLE.id, facilityId: 'DC1-R01' }).success).toBe(
      true,
    );
  });

  it('rejects a non-uuid rack role id', () => {
    expect(CreateDcimRackRequestSchema.safeParse({ ...create, roleId: 'COMPUTE' }).success).toBe(false);
  });

  it('rejects a blank or oversized facility id', () => {
    expect(CreateDcimRackRequestSchema.safeParse({ ...create, facilityId: '  ' }).success).toBe(false);
    expect(CreateDcimRackRequestSchema.safeParse({ ...create, facilityId: 'x'.repeat(51) }).success).toBe(false);
  });
});

describe('UpdateDcimRackRequestSchema', () => {
  it('clears the rack role and facility id with null', () => {
    expect(UpdateDcimRackRequestSchema.safeParse({ roleId: null, facilityId: null }).success).toBe(true);
  });

  it('rejects a non-uuid rack role id', () => {
    expect(UpdateDcimRackRequestSchema.safeParse({ roleId: 'COMPUTE' }).success).toBe(false);
  });
});

describe('DcimRackListQuerySchema', () => {
  it('filters by rack role id and tag id', () => {
    const parsed = DcimRackListQuerySchema.parse({ roleId: ROLE.id, tagId: TAG.id });
    expect(parsed.roleId).toBe(ROLE.id);
    expect(parsed.tagId).toEqual([TAG.id]);
  });

  it('rejects a non-uuid rack role filter', () => {
    expect(DcimRackListQuerySchema.safeParse({ roleId: 'COMPUTE' }).success).toBe(false);
  });
});
