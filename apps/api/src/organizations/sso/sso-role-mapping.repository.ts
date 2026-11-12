import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database';
import { PrismaClient } from 'src/prisma/prisma.client';

const roleMappingWithRoleNameInclude = {
  internalRole: { select: { id: true, name: true } },
} as const;

export interface SsoRoleSyncConfig {
  claimName: string | null;
  mappings: { externalValue: string; internalRoleId: string }[];
}

@Injectable()
export class SsoRoleMappingsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** Login-time read: claim name + mappings, skipping the mappings query when unconfigured. Accepts
   *  an optional `tx` so a lock holder reads through it instead of a second pooled connection. */
  async findRoleSyncConfig(providerId: string, tx?: Prisma.TransactionClient): Promise<SsoRoleSyncConfig | null> {
    const executor = tx ?? this.prisma;
    const provider = await executor.ssoProvider.findUnique({
      where: { providerId },
      select: { rolesClaimName: true },
    });
    if (!provider) return null;
    if (!provider.rolesClaimName) return { claimName: null, mappings: [] };
    const mappings = await executor.ssoRoleMapping.findMany({
      where: { providerId },
      select: { externalValue: true, internalRoleId: true },
    });
    return { claimName: provider.rolesClaimName, mappings };
  }

  findAllForProvider(providerId: string) {
    return this.prisma.ssoRoleMapping.findMany({
      where: { providerId },
      include: roleMappingWithRoleNameInclude,
      orderBy: { externalValue: 'asc' },
    });
  }

  findByIdForProvider(id: string, providerId: string) {
    return this.prisma.ssoRoleMapping.findFirst({ where: { id, providerId } });
  }

  upsert(providerId: string, externalValue: string, internalRoleId: string) {
    return this.prisma.ssoRoleMapping.upsert({
      where: { providerId_externalValue: { providerId, externalValue } },
      create: { providerId, externalValue, internalRoleId },
      update: { internalRoleId },
      include: roleMappingWithRoleNameInclude,
    });
  }

  delete(id: string) {
    return this.prisma.ssoRoleMapping.delete({ where: { id } });
  }
}
