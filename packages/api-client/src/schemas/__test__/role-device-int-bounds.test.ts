// The role-device update requests that write int4 columns — pdu, switch, cdu, rack brush, patch panel —
// reject overflowing values while keeping their existing nonnegative/integer rules.
import { describe, expect, it } from 'vitest';
import { UpdateCduRequestSchema } from '../cdus';
import { UpdatePatchPanelRequestSchema } from '../patch-panels';
import { UpdatePduRequestSchema } from '../pdus';
import { UpdateRackBrushRequestSchema } from '../rack-brushes';
import { UpdateSwitchRequestSchema } from '../switches';

const INT4_MAX = 2147483647;

describe.each([
  ['UpdatePduRequestSchema', UpdatePduRequestSchema, ['outletCount', 'ratedAmperage']],
  ['UpdateSwitchRequestSchema', UpdateSwitchRequestSchema, ['portCount']],
  ['UpdateCduRequestSchema', UpdateCduRequestSchema, ['ratedThermalCapacityKw']],
  ['UpdateRackBrushRequestSchema', UpdateRackBrushRequestSchema, ['rackUnitHeight']],
  ['UpdatePatchPanelRequestSchema', UpdatePatchPanelRequestSchema, ['portCount', 'rackUnitHeight']],
])('%s', (_label, schema, fields) => {
  const ok = (field: string, value: unknown) => schema.safeParse({ [field]: value }).success;

  describe.each(fields)('%s', (field) => {
    it.each([0, 1, INT4_MAX])('accepts %i, which the int4 column holds', (value) => {
      expect(ok(field, value)).toBe(true);
    });

    it.each([INT4_MAX + 1, 3000000000, 1e21])('rejects %d, which overflows the int4 column', (value) => {
      expect(ok(field, value)).toBe(false);
    });

    it('keeps rejecting negative and fractional values', () => {
      expect(ok(field, -1)).toBe(false);
      expect(ok(field, 2.5)).toBe(false);
    });

    it('still accepts null to clear the column', () => {
      expect(ok(field, null)).toBe(true);
    });
  });
});

describe('UpdateCduRequestSchema.ratedFlowRateLpm', () => {
  it('stays unbounded above, because the column is a float', () => {
    const result = UpdateCduRequestSchema.safeParse({ ratedFlowRateLpm: 1e21 });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.ratedFlowRateLpm).toBe(1e21);
  });
});
