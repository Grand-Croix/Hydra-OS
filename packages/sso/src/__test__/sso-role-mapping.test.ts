import { describe, expect, it } from 'vitest';
import { extractClaimValues, resolveMappedRoleEntries, resolveMappedRoleIds } from '../sso-role-mapping';

describe('extractClaimValues', () => {
  it('reads an array claim, dropping non-string entries', () => {
    expect(extractClaimValues({ roles: ['Admin', 42, 'Billing.Manager', null] }, 'roles')).toEqual([
      'Admin',
      'Billing.Manager',
    ]);
  });

  it('wraps a bare string claim in a single-element array (Entra collapses a single App Role to a string)', () => {
    expect(extractClaimValues({ roles: 'Admin' }, 'roles')).toEqual(['Admin']);
  });

  it('returns no values when the claim is absent', () => {
    expect(extractClaimValues({}, 'roles')).toEqual([]);
  });

  it('returns no values for an unsupported claim shape instead of throwing', () => {
    expect(extractClaimValues({ roles: { nested: true } }, 'roles')).toEqual([]);
    expect(extractClaimValues({ roles: 42 }, 'roles')).toEqual([]);
  });

  it('reads a namespaced custom claim name', () => {
    expect(extractClaimValues({ 'https://example.com/roles': ['Admin'] }, 'https://example.com/roles')).toEqual([
      'Admin',
    ]);
  });
});

describe('resolveMappedRoleIds', () => {
  const mappings = [
    { externalValue: 'Admin', internalRoleId: 'role-admin' },
    { externalValue: 'Billing.Manager', internalRoleId: 'role-billing' },
  ];

  it('returns [] when no claim name is configured', () => {
    expect(resolveMappedRoleIds({ roles: ['Admin'] }, null, mappings)).toEqual([]);
    expect(resolveMappedRoleIds({ roles: ['Admin'] }, undefined, mappings)).toEqual([]);
  });

  it('returns [] when the configured claim is absent from the claims', () => {
    expect(resolveMappedRoleIds({}, 'roles', mappings)).toEqual([]);
  });

  it('returns [] when no claim value has a mapping entry', () => {
    expect(resolveMappedRoleIds({ roles: ['Unmapped'] }, 'roles', mappings)).toEqual([]);
  });

  it('resolves a single matching claim value to its mapped role id', () => {
    expect(resolveMappedRoleIds({ roles: ['Admin'] }, 'roles', mappings)).toEqual(['role-admin']);
  });

  it('resolves every matching value when several claim values are present', () => {
    expect(resolveMappedRoleIds({ roles: ['Admin', 'Billing.Manager'] }, 'roles', mappings)).toEqual([
      'role-admin',
      'role-billing',
    ]);
  });

  it('deduplicates when two claim values map to the same internal role', () => {
    const sameTarget = [
      { externalValue: 'Admin', internalRoleId: 'role-admin' },
      { externalValue: 'Superuser', internalRoleId: 'role-admin' },
    ];
    expect(resolveMappedRoleIds({ roles: ['Admin', 'Superuser'] }, 'roles', sameTarget)).toEqual(['role-admin']);
  });

  it('resolves a bare string claim value the same as a single-element array', () => {
    expect(resolveMappedRoleIds({ roles: 'Admin' }, 'roles', mappings)).toEqual(['role-admin']);
  });
});

describe('resolveMappedRoleEntries', () => {
  const mappings = [
    { externalValue: 'Admin', internalRoleId: 'role-admin' },
    { externalValue: 'Billing.Manager', internalRoleId: 'role-billing' },
  ];

  it('returns [] when no claim name is configured', () => {
    expect(resolveMappedRoleEntries({ roles: ['Admin'] }, null, mappings)).toEqual([]);
  });

  it('returns [] when no claim value has a mapping entry', () => {
    expect(resolveMappedRoleEntries({ roles: ['Unmapped'] }, 'roles', mappings)).toEqual([]);
  });

  it('pairs every matching claim value with the internal role id it resolves to, undeduplicated', () => {
    expect(resolveMappedRoleEntries({ roles: ['Admin', 'Billing.Manager'] }, 'roles', mappings)).toEqual([
      { externalValue: 'Admin', internalRoleId: 'role-admin' },
      { externalValue: 'Billing.Manager', internalRoleId: 'role-billing' },
    ]);
  });

  it('keeps every presented value that maps to the same internal role, unlike resolveMappedRoleIds', () => {
    const sameTarget = [
      { externalValue: 'Admin', internalRoleId: 'role-admin' },
      { externalValue: 'Superuser', internalRoleId: 'role-admin' },
    ];
    expect(resolveMappedRoleEntries({ roles: ['Admin', 'Superuser'] }, 'roles', sameTarget)).toEqual([
      { externalValue: 'Admin', internalRoleId: 'role-admin' },
      { externalValue: 'Superuser', internalRoleId: 'role-admin' },
    ]);
  });
});
