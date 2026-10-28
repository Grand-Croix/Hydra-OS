import { describe, expect, it } from 'vitest';
import {
  DcimFrontPortListQuerySchema,
  DcimFrontPortSchema,
  DcimRearPortListQuerySchema,
  DcimRearPortSchema,
} from '../dcim';

const DEVICE = { id: '33333333-3333-3333-3333-333333333333', name: 'PP-patch-panel-003', role: 'PatchPanel' };
const REAR = { id: '44444444-4444-4444-4444-444444444444', name: 'Rear1', positions: 12 };
const base = {
  description: null,
  deviceId: DEVICE.id,
  device: DEVICE,
  type: 'LC',
  cable: null,
  connectedEndpoint: null,
  pathStatus: 'notCabled',
  occupied: false,
  tags: [],
  createdAt: '2026-10-07T00:00:00Z',
  updatedAt: '2026-10-07T00:00:00Z',
};

describe('patch panel port schemas', () => {
  it('nests the rear port a front port passes through', () => {
    const front = {
      ...base,
      id: '11111111-1111-1111-1111-111111111111',
      name: 'Front1',
      rearPortId: REAR.id,
      rearPort: REAR,
      rearPortPosition: 1,
    };
    expect(DcimFrontPortSchema.safeParse(front).success).toBe(true);
    expect(DcimFrontPortSchema.safeParse({ ...front, rearPort: undefined }).success).toBe(false);
  });

  it('lists the front ports mapped onto a rear port', () => {
    const rear = {
      ...base,
      ...REAR,
      frontPorts: [{ id: '11111111-1111-1111-1111-111111111111', name: 'Front1', rearPortPosition: 1 }],
    };
    expect(DcimRearPortSchema.safeParse(rear).success).toBe(true);
  });

  it('accept the shared port filters, and the rear port filter on front ports', () => {
    expect(DcimFrontPortListQuerySchema.parse({ rearPortId: REAR.id, cabled: 'false' })).toMatchObject({
      rearPortId: REAR.id,
      cabled: false,
    });
    expect(DcimRearPortListQuerySchema.parse({ deviceRole: 'PatchPanel', connected: 'true' })).toMatchObject({
      deviceRole: 'PatchPanel',
      connected: true,
    });
  });
});
