/** The audience that may hold a key: any organization, or the operator audience only. @experimental */
export type PluginPermissionScope = 'tenant' | 'operator';

export interface PluginPermissionDefinition {
  resource: string;
  action: string;
  description: string;
  /** Capture config, independent of the action name. Same contract as the host catalog. */
  audit: 'mutating' | 'read-only';
  /** Default 'tenant'. A system role has no row for an operator-scope key. @experimental */
  scope?: PluginPermissionScope;
}

export type PluginRoleGrants = Readonly<Record<string, readonly string[]>>;

export interface PluginPermissionSource {
  plugin: {
    id: string;
    permissions?: readonly PluginPermissionDefinition[];
    roleGrants?: PluginRoleGrants;
  };
}

const AUDIT_VALUES = new Set<PluginPermissionDefinition['audit']>(['mutating', 'read-only']);
const SCOPE_VALUES = new Set<PluginPermissionScope>(['tenant', 'operator']);

function permissionKey(resource: string, action: string): string {
  return `${resource}:${action}`;
}

function assertPermissionShape(pluginId: string, permission: PluginPermissionDefinition): void {
  if (permission.resource === '' || permission.resource.includes(':')) {
    throw new Error(
      `Plugin "${pluginId}" permission resource "${permission.resource}" must be a non-empty string without ':'`,
    );
  }
  if (permission.action === '' || permission.action.includes(':')) {
    throw new Error(
      `Plugin "${pluginId}" permission action "${permission.action}" must be a non-empty string without ':'`,
    );
  }
  if (!AUDIT_VALUES.has(permission.audit)) {
    throw new Error(
      `Plugin "${pluginId}" permission ${permissionKey(permission.resource, permission.action)} must set audit to mutating or read-only`,
    );
  }
  if (permission.scope !== undefined && !SCOPE_VALUES.has(permission.scope)) {
    throw new Error(
      `Plugin "${pluginId}" permission ${permissionKey(permission.resource, permission.action)} must set scope to tenant or operator`,
    );
  }
}

/** Union core + plugin keys. Disabled-but-loaded plugins still contribute so the catalog does not flap with credentials. */
export function mergePluginPermissions(
  core: readonly PluginPermissionDefinition[],
  plugins: readonly PluginPermissionSource[],
): PluginPermissionDefinition[] {
  const merged: PluginPermissionDefinition[] = [...core];
  const owners = new Map<string, string>();
  for (const permission of core) {
    owners.set(permissionKey(permission.resource, permission.action), 'core');
  }

  for (const entry of plugins) {
    const declared = entry.plugin.permissions;
    if (declared === undefined || declared.length === 0) continue;
    for (const permission of declared) {
      assertPermissionShape(entry.plugin.id, permission);
      const key = permissionKey(permission.resource, permission.action);
      const existing = owners.get(key);
      if (existing !== undefined) {
        throw new Error(`Permission "${key}" collided: declared by ${existing} and plugin "${entry.plugin.id}"`);
      }
      owners.set(key, `plugin "${entry.plugin.id}"`);
      merged.push(permission);
    }
  }

  return merged;
}

export function collectPluginRoleGrants(
  plugins: readonly PluginPermissionSource[],
): ReadonlyMap<string, readonly string[]> {
  const grants = new Map<string, string[]>();
  for (const entry of plugins) {
    const declared = entry.plugin.roleGrants;
    if (declared === undefined) continue;
    const permissions = entry.plugin.permissions ?? [];
    const own = new Set(permissions.map((p) => permissionKey(p.resource, p.action)));
    const operatorScoped = new Set(
      permissions.filter((p) => p.scope === 'operator').map((p) => permissionKey(p.resource, p.action)),
    );
    for (const [slug, keys] of Object.entries(declared)) {
      for (const key of keys) {
        if (!own.has(key)) {
          throw new Error(
            `Plugin "${entry.plugin.id}" grants "${key}" to role "${slug}" but does not declare it in permissions`,
          );
        }
        if (operatorScoped.has(key)) {
          throw new Error(
            `Plugin "${entry.plugin.id}" grants operator-scope key "${key}" to role "${slug}"; a system role is granted tenant-scope keys only`,
          );
        }
      }
      grants.set(slug, [...(grants.get(slug) ?? []), ...keys]);
    }
  }
  return grants;
}
