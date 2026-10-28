import { describe, expect, it } from 'vitest';
import { PatchPanelsQuerySchema, UpdatePatchPanelRequestSchema } from '../patch-panels';
import { RackBrushesQuerySchema, UpdateRackBrushRequestSchema } from '../rack-brushes';

describe('UpdatePatchPanelRequestSchema', () => {
  it('accepts every role field, cleared or set', () => {
    expect(
      UpdatePatchPanelRequestSchema.safeParse({ panelType: 'fiber', portCount: 24, rackUnitHeight: 1 }).success,
    ).toBe(true);
    expect(
      UpdatePatchPanelRequestSchema.safeParse({ panelType: null, portCount: null, rackUnitHeight: null }).success,
    ).toBe(true);
    expect(UpdatePatchPanelRequestSchema.safeParse({}).success).toBe(true);
  });

  it.each([{ portCount: -1 }, { portCount: 2.5 }, { rackUnitHeight: -1 }, { panelType: '  ' }])(
    'rejects %j',
    (body) => {
      expect(UpdatePatchPanelRequestSchema.safeParse(body).success).toBe(false);
    },
  );

  it('has no power status', () => {
    expect(UpdatePatchPanelRequestSchema.parse({ powerStatus: 'On' })).not.toHaveProperty('powerStatus');
  });
});

describe('UpdateRackBrushRequestSchema', () => {
  it('accepts every role field, cleared or set', () => {
    expect(UpdateRackBrushRequestSchema.safeParse({ brushMaterial: 'nylon', rackUnitHeight: 2 }).success).toBe(true);
    expect(UpdateRackBrushRequestSchema.safeParse({ brushMaterial: null, rackUnitHeight: null }).success).toBe(true);
  });

  it.each([{ rackUnitHeight: 1.5 }, { rackUnitHeight: -2 }, { brushMaterial: '' }])('rejects %j', (body) => {
    expect(UpdateRackBrushRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe('passive device list queries', () => {
  it.each([PatchPanelsQuerySchema, RackBrushesQuerySchema])(
    'parse the shared filters and the decommissioned flag',
    (schema) => {
      const query = schema.parse({
        decommissioned: 'true',
        unracked: 'true',
        zoneId: '4b6f1f5e-0000-4000-8000-000000000001',
      });
      expect(query.decommissioned).toBe(true);
      expect(query.unracked).toBe(true);
    },
  );
});
