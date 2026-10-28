import { randomBytes } from 'node:crypto';

import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { getTelemetryMeter } from '@repo/telemetry';
import { getErrorMessage } from '@repo/utils';

import { GrantResponseSchema, type GrantResponse, type GrantRow } from '../schemas';

import { BrokkrStateReader } from './brokkr-state.reader';
import { GrantRepository } from './grant.repository';
import { NetbirdApiClient } from './netbird-api.client';
import { LedgerRepository } from './netbird-ledger.repository';
import { jitGrantName } from './netbird-names';
import { ignoreMissing } from './netbird-utils';

@Injectable()
export class JitGrantService {
  private readonly logger = new Logger(JitGrantService.name);

  private readonly meter = getTelemetryMeter('brokkr-hub');
  private readonly grantsCreated = this.meter.createCounter('brokkr.netbird.grants_created', {
    description: 'JIT zone-access grants minted',
  });
  private readonly grantsRevoked = this.meter.createCounter('brokkr.netbird.grants_revoked', {
    description: 'JIT zone-access grants revoked, labelled by outcome',
  });

  constructor(
    private readonly netbird: NetbirdApiClient,
    private readonly grants: GrantRepository,
    private readonly ledger: LedgerRepository,
    private readonly state: BrokkrStateReader,
  ) {}

  async requestGrant(
    zoneId: string,
    ttlHours: number,
    requester: { userId: string; email: string },
    organizationId: string,
  ): Promise<GrantResponse> {
    await this.state.assertZoneOwnedBy(zoneId, organizationId);
    const zone = await this.state.getZoneById(zoneId);
    if (!zone) throw new NotFoundException('Zone not found');
    const [bridgeGroup, hostsGroup] = await Promise.all([
      this.ledger.get(zoneId, 'bridgeGroup'),
      this.ledger.get(zoneId, 'hostsGroup'),
    ]);
    const bridgeGroupId = bridgeGroup?.externalId;
    const hostsGroupId = hostsGroup?.externalId;
    if (!bridgeGroupId || !hostsGroupId) {
      throw new BadRequestException('Zone NetBird groups are not provisioned yet — reconcile the zone first');
    }

    const groupName = jitGrantName(zone, requester.email || requester.userId, randomShortId());
    const expiresSeconds = ttlHours * 3600;

    let groupId: string | undefined;
    let policyId: string | undefined;
    let setupKeyId: string | undefined;
    let setupKeyPlaintext: string;
    try {
      const ephemeralGroup = await this.netbird.createGroup(groupName);
      groupId = ephemeralGroup.id;
      const policy = await this.netbird.createPolicy({
        name: groupName,
        enabled: true,
        rules: [
          {
            name: groupName,
            enabled: true,
            action: 'accept',
            bidirectional: true,
            protocol: 'all',
            sources: [ephemeralGroup.id],
            destinations: [bridgeGroupId, hostsGroupId],
          },
        ],
      });
      policyId = policy.id;
      const setupKey = await this.netbird.createSetupKey({
        name: groupName,
        expiresSeconds,
        autoGroups: [ephemeralGroup.id],
      });
      setupKeyId = setupKey.id;
      setupKeyPlaintext = setupKey.key;
    } catch (error) {
      await this.rollbackNetbirdObjects(policyId, setupKeyId, groupId);
      throw error;
    }

    const expiresAt = new Date(Date.now() + expiresSeconds * 1000);
    let row: GrantRow;
    try {
      row = await this.grants.create({
        zoneId,
        requestedBy: requester.userId,
        requestedByEmail: requester.email ?? null,
        groupId,
        policyId,
        setupKeyId,
        expiresAt,
      });
    } catch (error) {
      await this.rollbackNetbirdObjects(policyId, setupKeyId, groupId);
      throw error;
    }

    this.grantsCreated.add(1);
    return GrantResponseSchema.parse({
      id: row.id,
      zoneId: row.zoneId,
      setupKey: setupKeyPlaintext,
      expiresAt: row.expiresAt,
    });
  }

  async listGrants(organizationId: string, zoneId?: string): Promise<GrantRow[]> {
    return this.grants.listActive(organizationId, zoneId);
  }

  async cleanup(): Promise<void> {
    await this.revokeEach(await this.grants.findExpiredUnrevoked());
  }

  async revokeActiveForZone(zoneId: string): Promise<void> {
    await this.revokeEach(await this.grants.findActiveByZone(zoneId));
  }

  private async revokeEach(grants: GrantRow[]): Promise<void> {
    for (const grant of grants) {
      try {
        await this.expireGrant(grant);
        this.grantsRevoked.add(1, { status: 'success' });
      } catch (error) {
        this.grantsRevoked.add(1, { status: 'failure' });
        this.logger.error(`Failed to expire grant ${grant.id}: ${getErrorMessage(error)}`);
      }
    }
  }

  private async expireGrant(grant: GrantRow): Promise<void> {
    const deleted = await this.deleteNetbirdObjects(grant.policyId, grant.setupKeyId, grant.groupId);
    if (!deleted) {
      throw new Error(`NetBird cleanup incomplete for grant ${grant.id}; leaving unrevoked for retry`);
    }
    await this.grants.markRevoked(grant.id);
  }

  private async rollbackNetbirdObjects(policyId?: string, setupKeyId?: string, groupId?: string): Promise<void> {
    await this.deleteNetbirdObjects(policyId, setupKeyId, groupId);
  }

  private async deleteNetbirdObjects(policyId?: string, setupKeyId?: string, groupId?: string): Promise<boolean> {
    let allDeleted = true;
    if (policyId) {
      try {
        await ignoreMissing(this.netbird.deletePolicy(policyId));
      } catch (error) {
        allDeleted = false;
        this.logger.warn(`Failed to delete NetBird policy ${policyId}: ${getErrorMessage(error)}`);
      }
    }
    if (setupKeyId) {
      try {
        await ignoreMissing(this.netbird.deleteSetupKey(setupKeyId));
      } catch (error) {
        allDeleted = false;
        this.logger.warn(`Failed to delete NetBird setup key ${setupKeyId}: ${getErrorMessage(error)}`);
      }
    }
    if (groupId) {
      try {
        await ignoreMissing(this.netbird.deleteGroup(groupId));
      } catch (error) {
        allDeleted = false;
        this.logger.warn(`Failed to delete NetBird group ${groupId}: ${getErrorMessage(error)}`);
      }
    }
    return allDeleted;
  }
}

function randomShortId(): string {
  return randomBytes(4).toString('hex');
}
