import { Injectable } from '@nestjs/common';
import { PrismaClient } from 'src/prisma/prisma.client';

export interface SsoProviderWrite {
  organizationId?: string;
  enabled?: boolean;
  required?: boolean;
  issuer?: string;
  domain?: string;
  oidcConfig?: string;
  domainVerificationToken?: string;
  domainVerifiedAt?: Date | null;
  domainSupersededAt?: Date | null;
  rolesClaimName?: string | null;
}

export interface SsoProviderCreate extends SsoProviderWrite {
  providerId: string;
  userId: string;
  issuer: string;
  domain: string;
  oidcConfig: string;
}

/** Everything `isRoleLockedByIdp` needs to decide whether a member's role is IdP-managed, in one query. */
export interface SsoLockGateInfo {
  domain: string;
  enabled: boolean;
  rolesClaimName: string | null;
  roleMappingCount: number;
}

export interface SsoRoleSyncDiagnostic {
  claimValue: string | null;
  resolvedRoleId: string;
  verifiedAt: Date;
}

@Injectable()
export class OrganizationSsoRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findByProviderId(providerId: string) {
    return this.prisma.ssoProvider.findUnique({ where: { providerId } });
  }

  findAllVerified() {
    return this.prisma.ssoProvider.findMany({ where: { domainVerifiedAt: { not: null } } });
  }

  /** One query for the role-edit lock gate: domain, enabled, claim name, and mapping count. */
  async findLockGateInfo(organizationId: string): Promise<SsoLockGateInfo | null> {
    const provider = await this.prisma.ssoProvider.findFirst({
      where: { organizationId },
      select: {
        domain: true,
        enabled: true,
        rolesClaimName: true,
        _count: { select: { roleMappings: true } },
      },
    });
    if (!provider) return null;
    return {
      domain: provider.domain,
      enabled: provider.enabled,
      rolesClaimName: provider.rolesClaimName,
      roleMappingCount: provider._count.roleMappings,
    };
  }

  /** Best-effort "most-recent-success" snapshot of role-claim resolution; last-write-wins, not a history. */
  recordRoleSyncDiagnostic(providerId: string, diagnostic: SsoRoleSyncDiagnostic) {
    return this.prisma.ssoProvider.update({
      where: { providerId },
      data: {
        lastRoleSyncVerifiedAt: diagnostic.verifiedAt,
        lastRoleSyncClaimValue: diagnostic.claimValue,
        lastRoleSyncResolvedRoleId: diagnostic.resolvedRoleId,
      },
    });
  }

  create(data: SsoProviderCreate) {
    return this.prisma.ssoProvider.create({ data });
  }

  update(providerId: string, data: SsoProviderWrite) {
    return this.prisma.ssoProvider.update({ where: { providerId }, data });
  }

  async updateAndUnlinkAccounts(providerId: string, data: SsoProviderWrite) {
    const [row] = await this.prisma.$transaction([
      this.prisma.ssoProvider.update({ where: { providerId }, data }),
      this.prisma.account.deleteMany({ where: { providerId } }),
    ]);
    return row;
  }

  /** Displaces other claims on the domain, then verifies via compare-and-swap; count !== 1 means the row changed or was deleted mid-lookup. */
  async markDomainVerified(providerId: string, domain: string, verificationToken: string, verifiedAt: Date) {
    const [, { count }] = await this.prisma.$transaction([
      this.prisma.ssoProvider.updateMany({
        where: { domain, providerId: { not: providerId } },
        data: { domainVerifiedAt: null, domainSupersededAt: verifiedAt, enabled: false, required: false },
      }),
      this.prisma.ssoProvider.updateMany({
        where: { providerId, domain, domainVerificationToken: verificationToken, domainVerifiedAt: null },
        data: { domainVerifiedAt: verifiedAt, domainSupersededAt: null },
      }),
    ]);
    return count;
  }

  delete(providerId: string) {
    return this.prisma.ssoProvider.delete({ where: { providerId } });
  }

  deleteWithLinkedAccounts(providerId: string) {
    return this.prisma.$transaction([
      this.prisma.account.deleteMany({ where: { providerId } }),
      this.prisma.ssoProvider.delete({ where: { providerId } }),
    ]);
  }
}
