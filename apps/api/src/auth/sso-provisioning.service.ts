import { PLUGIN_EVENT_BUS, type PluginEventBus } from '@hydrahost/plugin-sdk';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { RbacService, rolePermissionKeys } from '@repo/auth/rbac';
import { OrganizationMembershipRole, Prisma } from '@repo/database';
import { domainMatches, resolveMappedRoleEntries, resolveMappedRoleIds } from '@repo/sso';
import { Logger } from 'src/common/decorators/logger.decorator';
import { getErrorMessage } from 'src/common/error-utils';
import { EventLogService } from 'src/event-log/event-log.service';
import { LoggerService } from 'src/logger/logger.service';
import { OrganizationInvitationsRepository } from 'src/organizations/invitations/organization-invitations.repository';
import { recordMemberRoleChanged } from 'src/organizations/members/member-role-changed-event';
import { OrganizationMembershipsRepository } from 'src/organizations/members/organization-members.repository';
import { OrganizationSsoRepository } from 'src/organizations/sso/organization-sso.repository';
import { SsoRoleMappingsRepository } from 'src/organizations/sso/sso-role-mapping.repository';
import { PrismaClient } from 'src/prisma/prisma.client';

export interface SsoProvisionUserData {
  userId: string;
  email: string;
  providerId: string;
  organizationId: string;
  domain: string;
  claims: Record<string, unknown>;
}

type ResolvedRole = Awaited<ReturnType<RbacService['getRoleById']>>;

@Injectable()
export class SsoProvisioningService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly rbacService: RbacService,
    private readonly memberships: OrganizationMembershipsRepository,
    private readonly invitations: OrganizationInvitationsRepository,
    @Inject(PLUGIN_EVENT_BUS) private readonly eventBus: PluginEventBus,
    @Logger(SsoProvisioningService.name) private readonly logger: LoggerService,
    private readonly roleMappings: SsoRoleMappingsRepository,
    private readonly ssoProviders: OrganizationSsoRepository,
    private readonly eventLog: EventLogService,
  ) {}

  async provision(data: SsoProvisionUserData): Promise<void> {
    const { userId, organizationId } = data;
    const email = data.email.trim().toLowerCase();

    const existing = await this.memberships.findByUserIdAndOrganizationIdIncludingRemoved(userId, organizationId);
    if (existing && existing.deletedAt === null) {
      this.logger.debug(`SSO login for existing member user=${userId} org=${organizationId}`);
      await this.trySyncRoleOnExistingMember(data);
      return;
    }
    if (existing) {
      this.logger.log(
        `SSO login skipped re-admission of removed member user=${userId} org=${organizationId}; explicit re-invitation required`,
      );
      return;
    }

    const invitation = await this.invitations.findPendingByEmailAndOrganization(email, organizationId);
    if (invitation) {
      // An admin's explicit invitation is a deliberate human decision; never silently override its
      // assigned role with whatever the IdP claim would otherwise resolve to.
      await this.acceptInvitation(invitation, userId, organizationId, email);
      return;
    }

    const emailDomain = email.split('@')[1];
    if (!emailDomain || !domainMatches(emailDomain, data.domain)) {
      this.logger.debug(`SSO login domain mismatch user=${userId} org=${organizationId}; no auto-join`);
      return;
    }

    const defaultRoleId = await this.memberships.requireSystemRoleId(OrganizationMembershipRole.Member);
    const created = await this.rbacService.withOwnerLock(organizationId, async (tx) => {
      if (await this.memberships.findByUserIdAndOrganizationIdIncludingRemoved(userId, organizationId, tx)) {
        return null;
      }
      const mappedRoleId = await this.resolveMappedRoleId(data, tx);
      const roleId = mappedRoleId ?? defaultRoleId;
      const member = await this.memberships.create(
        organizationId,
        userId,
        OrganizationMembershipRole.Member,
        roleId,
        tx,
      );
      if (mappedRoleId) await this.emitRoleChanged(tx, member.id, data, mappedRoleId, true);
      return roleId;
    });

    if (created) {
      this.logger.log(`SSO auto-provisioned user=${userId} in org=${organizationId} via domain match role=${created}`);
      await this.emitMemberAdded(organizationId, userId, email);
    }
  }

  private async acceptInvitation(
    invitation: { id: string; assignedRoleId: string },
    userId: string,
    organizationId: string,
    email: string,
  ): Promise<void> {
    const outcome = await this.rbacService.withOwnerLock(organizationId, async (tx) => {
      const role = await this.rbacService.getRoleById(invitation.assignedRoleId, organizationId, tx);
      const claimed = await this.invitations.claimPendingAsAccepted(invitation.id, tx);
      if (!claimed) {
        return (await this.memberships.findByUserIdAndOrganizationId(userId, organizationId, tx))
          ? 'concurrent'
          : 'lost';
      }
      await this.memberships.create(organizationId, userId, OrganizationMembershipRole.Member, role.id, tx);
      return 'created';
    });

    if (outcome === 'lost') {
      this.logger.warn(
        `SSO invitation ${invitation.id} claimed concurrently without a membership user=${userId} org=${organizationId}; sign-in continues`,
      );
      return;
    }
    if (outcome === 'created') {
      this.logger.log(`SSO claimed invitation ${invitation.id} user=${userId} org=${organizationId}`);
      await this.emitMemberAdded(organizationId, userId, email);
    }
  }

  /** Skips the owner-management lock when a pre-lock read (benign stale-read TOCTOU) shows no pending
   *  role change; otherwise re-reads the member and resolves the role on a fresh in-lock read, so a stale snapshot can't bypass the owner guard. */
  private async trySyncRoleOnExistingMember(data: SsoProvisionUserData): Promise<void> {
    const syncConfig = await this.roleMappings.findRoleSyncConfig(data.providerId);
    if (!syncConfig?.claimName) return;
    if (resolveMappedRoleIds(data.claims, syncConfig.claimName, syncConfig.mappings).length === 0) return;

    const updatedRoleId = await this.rbacService.withOwnerLock(data.organizationId, async (tx) => {
      const fresh = await this.memberships.findByUserIdAndOrganizationIdIncludingRemoved(
        data.userId,
        data.organizationId,
        tx,
      );
      if (!fresh || fresh.deletedAt !== null) {
        this.logger.warn(
          `SSO role-claim re-sync found no live membership under lock for user=${data.userId} org=${data.organizationId}; skipping`,
        );
        return null;
      }
      let currentRole: ResolvedRole;
      try {
        currentRole = await this.rbacService.getRoleById(fresh.assignedRoleId, data.organizationId, tx);
      } catch (error) {
        if (error instanceof NotFoundException) {
          this.logger.warn(
            `SSO role-claim re-sync skipped member with an unavailable current role user=${data.userId} org=${data.organizationId}`,
          );
          return null;
        }
        throw error;
      }
      if (currentRole.isOwnerCapable) {
        this.logger.warn(
          `SSO role-claim re-sync skipped owner-capable member user=${data.userId} org=${data.organizationId}`,
        );
        return null;
      }
      const mappedRoleId = await this.resolveMappedRoleId(data, tx);
      if (!mappedRoleId || mappedRoleId === fresh.assignedRoleId) return null;
      await this.memberships.updateAssignedRole(fresh.id, mappedRoleId, tx);
      await this.emitRoleChanged(tx, fresh.id, data, mappedRoleId);
      return mappedRoleId;
    });

    if (updatedRoleId) {
      this.logger.log(
        `SSO role-claim re-sync updated user=${data.userId} org=${data.organizationId} to role=${updatedRoleId}`,
      );
    }
  }

  /** Delegates to the shared member-role-changed writer, pinned to a SYSTEM actor (no
   *  request-scoped ContextService here) plus the SSO provider id that drove this re-sync. */
  private async emitRoleChanged(
    tx: Prisma.TransactionClient,
    membershipId: string,
    data: SsoProvisionUserData,
    mappedRoleId: string,
    initialGrant = false,
  ): Promise<void> {
    await recordMemberRoleChanged(this.eventLog, tx, {
      organizationId: data.organizationId,
      membershipId,
      roleId: mappedRoleId,
      actor: { actorType: 'SYSTEM', actorId: null, actorLabel: null },
      requestId: null,
      metadata: { ssoProviderId: data.providerId, ...(initialGrant ? { initialGrant: true } : {}) },
    });
  }

  /** Resolves the mapped role for these claims (null = nothing to apply: unconfigured, no match, or
   *  no candidate role available). Ties go to most permissions held. */
  private async resolveMappedRoleId(data: SsoProvisionUserData, tx: Prisma.TransactionClient): Promise<string | null> {
    const { providerId, organizationId, claims } = data;
    const config = await this.roleMappings.findRoleSyncConfig(providerId, tx);
    if (!config) return null;

    const resolvedEntries = resolveMappedRoleEntries(claims, config.claimName, config.mappings);
    if (resolvedEntries.length === 0) return null;

    // First wins: several external values can map to the same internal role, so a reverse lookup
    // from the winning role id could record a value this login never actually presented.
    const presentedValueByInternalRoleId = new Map<string, string>();
    for (const entry of resolvedEntries) {
      if (!presentedValueByInternalRoleId.has(entry.internalRoleId)) {
        presentedValueByInternalRoleId.set(entry.internalRoleId, entry.externalValue);
      }
    }
    const candidateIds = [...presentedValueByInternalRoleId.keys()];

    const candidates: ResolvedRole[] = [];
    for (const roleId of candidateIds) {
      try {
        candidates.push(await this.rbacService.getRoleById(roleId, organizationId, tx));
      } catch (error) {
        if (error instanceof NotFoundException) {
          this.logger.warn(
            `SSO role mapping for org=${organizationId} points at an unavailable role=${roleId}; ignoring this candidate`,
          );
          continue;
        }
        throw error;
      }
    }

    if (candidates.length === 0) return null;

    const eligible =
      candidates.some((role) => role.isOwnerCapable) && (await this.userIsBanned(data.userId, tx))
        ? candidates.filter((role) => !role.isOwnerCapable)
        : candidates;
    if (eligible.length < candidates.length) {
      this.logger.warn(
        `SSO role mapping skipped owner-capable role for banned user=${data.userId} org=${organizationId}`,
      );
    }
    if (eligible.length === 0) return null;

    const winner = eligible.reduce((highest, role) => (this.isHigherPrivilege(role, highest) ? role : highest));
    this.recordRoleSyncDiagnostic(providerId, winner.id, presentedValueByInternalRoleId.get(winner.id) ?? null);
    return winner.id;
  }

  /** Best-effort "a claim value successfully resolved to a mapped role" signal, purely diagnostic —
   *  never awaited by the sign-in path and never lets a write failure affect it. Last-write-wins. */
  private recordRoleSyncDiagnostic(providerId: string, resolvedRoleId: string, claimValue: string | null): void {
    void this.ssoProviders
      .recordRoleSyncDiagnostic(providerId, { claimValue, resolvedRoleId, verifiedAt: new Date() })
      .catch((error: unknown) => {
        this.logger.error(
          `Failed to record SSO role-sync diagnostic for provider ${providerId}: ${getErrorMessage(error)}`,
        );
      });
  }

  private async userIsBanned(userId: string, tx: Prisma.TransactionClient): Promise<boolean> {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { banned: true, banExpires: true } });
    return user !== null && this.rbacService.userIsBanned(user);
  }

  private isHigherPrivilege(candidate: ResolvedRole, current: ResolvedRole): boolean {
    const candidatePermissionCount = rolePermissionKeys(candidate).length;
    const currentPermissionCount = rolePermissionKeys(current).length;
    if (candidatePermissionCount !== currentPermissionCount) return candidatePermissionCount > currentPermissionCount;
    return candidate.id < current.id;
  }

  private async emitMemberAdded(organizationId: string, userId: string, email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true },
    });
    this.eventBus.emit('member.added', {
      organizationId,
      userId,
      email,
      firstName: user?.firstName ?? '',
      lastName: user?.lastName ?? '',
      role: OrganizationMembershipRole.Member,
    });
  }
}
