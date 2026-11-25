import { Inject, Injectable } from '@nestjs/common';
import { PrismaClient } from '@repo/database';
import { RBAC_CONFIG } from './constants';
import type { PermissionAudienceOptions, RbacConfig } from './types';
import { audienceCatalog, isOwnerCapable, normalizePermissionSet, operatorScopeKeys, permissionKey } from './types';

export const PRISMA_CLIENT = 'RBAC_PRISMA_CLIENT';

@Injectable()
export class RbacResolverService {
  constructor(
    @Inject(PRISMA_CLIENT) private readonly prisma: PrismaClient,
    @Inject(RBAC_CONFIG) private readonly config: RbacConfig,
  ) {}

  async resolveEffectivePermissions(roleId: string, options?: PermissionAudienceOptions): Promise<Set<string>> {
    const rolePermissions = await this.prisma.rolePermission.findMany({
      where: { roleId, role: { archivedAt: null } },
      include: { permission: true },
    });

    const catalog = this.config.permissions;
    const held = rolePermissions.map((rp) => permissionKey(rp.permission.resource, rp.permission.action));
    // an owner-capable role holds every operator-scope key with no row for it; the audience view still decides who gets them
    const keys = isOwnerCapable(catalog, held) ? [...held, ...operatorScopeKeys(catalog)] : held;

    return normalizePermissionSet(audienceCatalog(catalog, options), keys);
  }
}
