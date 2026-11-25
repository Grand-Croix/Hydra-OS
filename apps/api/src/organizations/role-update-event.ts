import type { UpdateRolePermissionsRequest } from '@repo/api-client';
import { roleUpdateEvent } from '@repo/auth/role-evidence';
import { z } from 'zod';

const PERMISSIONS_FIELD = 'permissions' satisfies keyof UpdateRolePermissionsRequest;

const RoleUpdateRequestSchema = z.object({ body: z.object({ [PERMISSIONS_FIELD]: z.unknown() }) });

export function roleUpdateActionKey(request: unknown): string {
  const parsed = RoleUpdateRequestSchema.safeParse(request);
  return roleUpdateEvent(parsed.success && parsed.data.body[PERMISSIONS_FIELD] !== undefined).actionKey;
}
