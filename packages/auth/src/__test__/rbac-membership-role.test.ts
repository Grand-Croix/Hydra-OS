import { describe, expect, it } from 'vitest';

import { membershipRoleForRole } from '../rbac';

describe('membershipRoleForRole', () => {
  it.each([
    ['owner', 'Owner'],
    ['admin', 'Admin'],
    ['member', 'Member'],
  ])('maps the system role %s to %s', (slug, expected) => {
    expect(membershipRoleForRole({ slug, isSystem: true })).toBe(expected);
  });

  it('gives Member to a system role with no legacy counterpart', () => {
    expect(membershipRoleForRole({ slug: 'operator', isSystem: true })).toBe('Member');
  });

  it('gives Member to a role of an organization, whatever its slug', () => {
    expect(membershipRoleForRole({ slug: 'admin', isSystem: false })).toBe('Member');
    expect(membershipRoleForRole({ slug: 'owner', isSystem: false })).toBe('Member');
  });
});
