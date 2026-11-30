import type { MemberRoleRow } from '@repo/sso';

import { MAIN_APP_PERMISSIONS } from './rbac/main-app-permissions.ts';
import { isOwnerCapable, rolePermissionKeys } from './rbac/types.ts';

export const isMainAppOwnerCapableRole = (role: MemberRoleRow): boolean =>
  isOwnerCapable(MAIN_APP_PERMISSIONS, rolePermissionKeys(role));
