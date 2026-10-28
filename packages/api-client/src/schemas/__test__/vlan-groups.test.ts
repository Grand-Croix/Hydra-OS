import { describe, expect, it } from 'vitest';
import { UpdateVlanGroupRequestSchema } from '../vlan-groups';

describe('UpdateVlanGroupRequestSchema', () => {
  it('zoneId is optional but NOT nullable (absent=no-op, uuid=move, null=rejected)', () => {
    expect(UpdateVlanGroupRequestSchema.safeParse({}).success).toBe(true);
    expect(UpdateVlanGroupRequestSchema.safeParse({ zoneId: '11111111-1111-4111-8111-111111111111' }).success).toBe(
      true,
    );
    expect(UpdateVlanGroupRequestSchema.safeParse({ zoneId: null }).success).toBe(false);
  });
});
