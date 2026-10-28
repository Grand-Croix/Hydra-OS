import { describe, expect, it } from 'vitest';
import {
  DcimPowerOutletListQuerySchema,
  DcimPowerOutletSchema,
  DcimPowerPortListQuerySchema,
  DcimPowerPortSchema,
} from '../dcim';

const DEVICE = { id: '33333333-3333-3333-3333-333333333333', name: 'pdu-r01-a', role: 'PDU' };
const NOT_CABLED = { cable: null, connectedEndpoint: null, pathStatus: 'notCabled', occupied: false };
const base = {
  id: '11111111-1111-1111-1111-111111111111',
  description: null,
  deviceId: DEVICE.id,
  device: DEVICE,
  ...NOT_CABLED,
  tags: [],
  createdAt: '2026-10-07T00:00:00Z',
  updatedAt: '2026-10-07T00:00:00Z',
};

describe('DcimPowerPortSchema', () => {
  it('carries the draws and a nullable feed side', () => {
    const port = { ...base, name: 'PSU1', type: 'IEC_C14', maximumDraw: 57, allocatedDraw: 48 };
    expect(DcimPowerPortSchema.safeParse({ ...port, feedSide: 'A' }).success).toBe(true);
    expect(DcimPowerPortSchema.safeParse({ ...port, feedSide: null }).success).toBe(true);
    expect(DcimPowerPortSchema.safeParse({ ...port, feedSide: 'C' }).success).toBe(false);
  });
});

describe('DcimPowerOutletSchema', () => {
  const outlet = { ...base, name: 'Bank1-1', type: 'IEC_C13', feedLegPhase: 'A', feedSide: 'B' };

  it('nests the inlet with its own feed side, or null when the PDU has no single inlet', () => {
    const inlet = { id: '44444444-4444-4444-4444-444444444444', name: 'Power Inlet', feedSide: null };
    expect(DcimPowerOutletSchema.safeParse({ ...outlet, powerPort: inlet }).success).toBe(true);
    expect(DcimPowerOutletSchema.safeParse({ ...outlet, powerPort: null }).success).toBe(true);
  });
});

describe('power list queries', () => {
  it('accept the shared port filters and the feed side', () => {
    const query = { zoneId: DEVICE.id, cabled: 'true', feedSide: 'B' };
    expect(DcimPowerPortListQuerySchema.parse(query)).toMatchObject({ cabled: true, feedSide: 'B' });
    expect(DcimPowerOutletListQuerySchema.parse({ ...query, feedLegPhase: 'C' })).toMatchObject({
      feedSide: 'B',
      feedLegPhase: 'C',
    });
    expect(DcimPowerPortListQuerySchema.safeParse({ feedSide: 'red' }).success).toBe(false);
  });
});
