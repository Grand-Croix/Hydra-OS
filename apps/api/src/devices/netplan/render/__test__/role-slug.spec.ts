import { DeviceRole } from '@repo/database';
import { describe, expect, it } from 'vitest';
import { mapRoleToNetplanSlug } from '../role-slug';

describe('mapRoleToNetplanSlug', () => {
  it('maps every DeviceRole — a new enum member cannot slip through untested', () => {
    // Iterating the enum rather than listing cases is the point: adding a role
    // fails the build at the Record, and fails here if it is left unconsidered.
    for (const role of Object.values(DeviceRole)) {
      const slug = mapRoleToNetplanSlug(role);
      expect(slug === null || (typeof slug === 'string' && slug.length > 0)).toBe(true);
    }
  });

  it('returns null for an unset role', () => {
    expect(mapRoleToNetplanSlug(null)).toBeNull();
  });

  it('pins the host roles the templates actually branch on', () => {
    expect(mapRoleToNetplanSlug(DeviceRole.Server)).toBe('marketplace-hosts');
    expect(mapRoleToNetplanSlug(DeviceRole.Bridge)).toBe('brokkr-bridge');
  });

  it('leaves fabric and facility roles unmapped so they never start VLAN-tagging', () => {
    // These have no host netplan. Giving them a slug outside NEVER_TAG_ROLES
    // would flip them to tagged, which is why they are deliberately null.
    for (const role of [
      DeviceRole.NetworkSwitch,
      DeviceRole.Switch,
      DeviceRole.Router,
      DeviceRole.PDU,
      DeviceRole.CDU,
      DeviceRole.RackBrush,
      DeviceRole.PatchPanel,
    ]) {
      expect(mapRoleToNetplanSlug(role)).toBeNull();
    }
  });
});
