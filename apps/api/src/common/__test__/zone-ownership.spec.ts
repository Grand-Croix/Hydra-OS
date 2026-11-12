import { describe, expect, it } from 'vitest';
import { deviceOwningOrganizationId } from '../zone-ownership';

describe('deviceOwningOrganizationId', () => {
  it('gives the supplier org precedence over the zone org', () => {
    expect(deviceOwningOrganizationId({ supplierId: 'supplier', zone: { organizationId: 'zone-org' } })).toBe(
      'supplier',
    );
  });

  it("falls back to the zone's org for a device with no supplier", () => {
    expect(deviceOwningOrganizationId({ supplierId: null, zone: { organizationId: 'zone-org' } })).toBe('zone-org');
  });

  it('is null when the device has neither', () => {
    expect(deviceOwningOrganizationId({ supplierId: null, zone: null })).toBeNull();
  });
});
