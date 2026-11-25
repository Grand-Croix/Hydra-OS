import type { OrganizationMemberRole, PermissionDefinition } from '@repo/api-client';
import { isGrantableApiKeyPermission } from '@repo/auth/api-key-permissions';

function permissionKey({ resource, action }: PermissionDefinition): string {
  return `${resource}:${action}`;
}

export function rolePermissionKeys(role: OrganizationMemberRole | undefined): Set<string> {
  return new Set(role?.rolePermissions.map(({ permission }) => permissionKey(permission)) ?? []);
}

export function assignableServiceUserRoles(
  roles: OrganizationMemberRole[],
  actorPermissions: ReadonlySet<string>,
): OrganizationMemberRole[] {
  return roles.filter((role) =>
    role.rolePermissions.every(({ permission }) => actorPermissions.has(permissionKey(permission))),
  );
}

export function mintableServiceUserPermissions(
  catalog: PermissionDefinition[],
  actorPermissions: ReadonlySet<string>,
  rolePermissions: ReadonlySet<string>,
): PermissionDefinition[] {
  return catalog.filter((permission) => {
    const key = permissionKey(permission);
    return actorPermissions.has(key) && rolePermissions.has(key) && isGrantableApiKeyPermission(key);
  });
}
