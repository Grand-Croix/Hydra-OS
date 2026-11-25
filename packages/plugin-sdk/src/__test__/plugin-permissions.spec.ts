import { describe, expect, it } from 'vitest';

import {
  collectPluginRoleGrants,
  mergePluginPermissions,
  type PluginPermissionDefinition,
} from '../plugin-permissions';

const CORE: PluginPermissionDefinition[] = [
  { resource: 'organization', action: 'read', description: 'View organization', audit: 'read-only' },
  { resource: 'organization', action: 'update', description: 'Update organization', audit: 'mutating' },
];

const BILLING_READ: PluginPermissionDefinition = {
  resource: 'billing',
  action: 'read',
  description: 'View billing',
  audit: 'read-only',
};

const BILLING_UPDATE: PluginPermissionDefinition = {
  resource: 'billing',
  action: 'update',
  description: 'Update billing',
  audit: 'mutating',
};

const PROBE_OPERATE: PluginPermissionDefinition = {
  resource: 'probe',
  action: 'operate',
  description: 'Probe',
  audit: 'mutating',
  scope: 'operator',
};

describe('mergePluginPermissions', () => {
  it('returns core unchanged when no plugin declares permissions', () => {
    expect(mergePluginPermissions(CORE, [{ plugin: { id: 'webvm-terminal' } }])).toEqual(CORE);
  });

  it('appends keys from all passed plugins', () => {
    const merged = mergePluginPermissions(CORE, [
      {
        plugin: {
          id: 'commerce',
          permissions: [BILLING_READ, BILLING_UPDATE],
        },
      },
    ]);

    expect(merged).toEqual([...CORE, BILLING_READ, BILLING_UPDATE]);
  });

  it('rejects a plugin key that collides with core', () => {
    expect(() =>
      mergePluginPermissions(CORE, [
        {
          plugin: {
            id: 'commerce',
            permissions: [{ resource: 'organization', action: 'read', description: 'Nope', audit: 'read-only' }],
          },
        },
      ]),
    ).toThrow('Permission "organization:read" collided: declared by core and plugin "commerce"');
  });

  it('rejects the same key declared by two plugins', () => {
    expect(() =>
      mergePluginPermissions(CORE, [
        { plugin: { id: 'commerce', permissions: [BILLING_READ] } },
        { plugin: { id: 'invoices', permissions: [BILLING_READ] } },
      ]),
    ).toThrow('Permission "billing:read" collided: declared by plugin "commerce" and plugin "invoices"');
  });

  it('rejects a resource that contains a colon', () => {
    expect(() =>
      mergePluginPermissions(CORE, [
        {
          plugin: {
            id: 'commerce',
            permissions: [{ resource: 'billing:account', action: 'read', description: 'Nope', audit: 'read-only' }],
          },
        },
      ]),
    ).toThrow('resource "billing:account" must be a non-empty string without \':\'');
  });

  it('rejects an empty resource', () => {
    expect(() =>
      mergePluginPermissions(CORE, [
        {
          plugin: {
            id: 'commerce',
            permissions: [{ resource: '', action: 'read', description: 'Nope', audit: 'read-only' }],
          },
        },
      ]),
    ).toThrow('resource "" must be a non-empty string without \':\'');
  });

  it('rejects an empty action', () => {
    expect(() =>
      mergePluginPermissions(CORE, [
        {
          plugin: {
            id: 'commerce',
            permissions: [{ resource: 'billing', action: '', description: 'Nope', audit: 'read-only' }],
          },
        },
      ]),
    ).toThrow('action "" must be a non-empty string without \':\'');
  });

  it('rejects an action that contains a colon', () => {
    expect(() =>
      mergePluginPermissions(CORE, [
        {
          plugin: {
            id: 'commerce',
            permissions: [{ resource: 'billing', action: 'read:all', description: 'Nope', audit: 'read-only' }],
          },
        },
      ]),
    ).toThrow('action "read:all" must be a non-empty string without \':\'');
  });

  it('rejects an audit value other than mutating or read-only', () => {
    expect(() =>
      mergePluginPermissions(CORE, [
        {
          plugin: {
            id: 'commerce',
            permissions: [
              {
                resource: 'billing',
                action: 'read',
                description: 'Nope',
                // @ts-expect-error runtime guard for untyped manifests
                audit: 'invalid',
              },
            ],
          },
        },
      ]),
    ).toThrow('must set audit to mutating or read-only');
  });

  it('keeps the scope of a plugin key in the merged catalog', () => {
    const merged = mergePluginPermissions(CORE, [{ plugin: { id: 'probe', permissions: [PROBE_OPERATE, BILLING_READ] } }]);

    expect(merged.find((p) => p.resource === 'probe')?.scope).toBe('operator');
    expect(merged.find((p) => p.resource === 'billing')?.scope).toBeUndefined();
  });

  it('rejects a scope value other than tenant or operator', () => {
    expect(() =>
      mergePluginPermissions(CORE, [
        {
          plugin: {
            id: 'probe',
            permissions: [
              {
                resource: 'probe',
                action: 'operate',
                description: 'Probe',
                audit: 'mutating',
                // @ts-expect-error runtime guard for untyped manifests
                scope: 'staff',
              },
            ],
          },
        },
      ]),
    ).toThrow('Plugin "probe" permission probe:operate must set scope to tenant or operator');
  });
});

describe('collectPluginRoleGrants', () => {
  it('returns nothing when no plugin grants a role', () => {
    expect(collectPluginRoleGrants([{ plugin: { id: 'webvm-terminal' } }]).size).toBe(0);
  });

  it('groups the granted keys by role slug across plugins', () => {
    const grants = collectPluginRoleGrants([
      {
        plugin: {
          id: 'commerce',
          permissions: [BILLING_READ, BILLING_UPDATE],
          roleGrants: { billing: ['billing:read', 'billing:update'], reader: ['billing:read'] },
        },
      },
      {
        plugin: {
          id: 'other',
          permissions: [{ resource: 'other', action: 'run', description: 'Run', audit: 'mutating' }],
          roleGrants: { billing: ['other:run'] },
        },
      },
    ]);

    expect(grants.get('billing')).toEqual(['billing:read', 'billing:update', 'other:run']);
    expect(grants.get('reader')).toEqual(['billing:read']);
  });

  it('rejects a grant of a key the plugin does not declare', () => {
    expect(() =>
      collectPluginRoleGrants([
        { plugin: { id: 'commerce', permissions: [BILLING_READ], roleGrants: { billing: ['organization:read'] } } },
      ]),
    ).toThrow('Plugin "commerce" grants "organization:read" to role "billing" but does not declare it in permissions');
  });

  it('rejects a role grant of an operator-scope key', () => {
    expect(() =>
      collectPluginRoleGrants([
        { plugin: { id: 'probe', permissions: [PROBE_OPERATE], roleGrants: { member: ['probe:operate'] } } },
      ]),
    ).toThrow(
      'Plugin "probe" grants operator-scope key "probe:operate" to role "member"; a system role is granted tenant-scope keys only',
    );
  });

  it('accepts a role grant of a tenant-scope key beside an operator-scope key', () => {
    const grants = collectPluginRoleGrants([
      {
        plugin: {
          id: 'probe',
          permissions: [PROBE_OPERATE, { ...BILLING_READ, scope: 'tenant' }],
          roleGrants: { member: ['billing:read'] },
        },
      },
    ]);

    expect(grants.get('member')).toEqual(['billing:read']);
  });
});
