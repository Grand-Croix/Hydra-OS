import { randomBytes } from 'node:crypto';

import { getPluginConfigToken } from '@hydrahost/plugin-sdk';
import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { getTelemetryMeter } from '@repo/telemetry';
import { getErrorMessage } from '@repo/utils';

import { GrantResponseSchema, type GrantResponse, type GrantRow, type NetbirdZoneAccessConfig } from '../schemas';

import { GrantRepository } from './grant.repository';
import { HydraOsStateReader } from './hydraos-state.reader';
import { NetbirdApiClient } from './netbird-api.client';
import { LedgerRepository } from './netbird-ledger.repository';
import { isPlanMode, NetbirdPlanModeException } from './netbird-mode';
import { jitGrantName } from './netbird-names';
import { ignoreMissing } from './netbird-utils';

const NETBIRD_CONFIG_TOKEN = getPluginConfigToken('netbird-zone-access');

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
    private readonly state: HydraOsStateReader,
    @Inject(NETBIRD_CONFIG_TOKEN) private readonly config: NetbirdZoneAccessConfig,
  ) {}

  async requestGrant(
    zoneId: string,
    ttlHours: number,
    requester: { userId: string; email: string },
  ): Promise<GrantResponse> {
    if (isPlanMode(this.config)) throw new NetbirdPlanModeException('A JIT grant');
    const zone = await this.state.getZoneById(zoneId);
    if (!zone) throw new NotFoundException('Zone not found');
    const zoneGroupId = (await this.ledger.get(zoneId, 'zoneGroup'))?.externalId;
    if (!zoneGroupId) {
      throw new BadRequestException('Zone NetBird group is not provisioned yet — reconcile the zone first');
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
            destinations: [zoneGroupId],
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

  async listGrants(zoneId?: string): Promise<GrantRow[]> {
    return this.grants.listActive(zoneId);
  }

  async cleanup(): Promise<void> {
    const expired = await this.grants.findExpiredUnrevoked();
    if (isPlanMode(this.config)) {
      if (expired.length > 0) this.logger.debug(`Plan mode: kept ${expired.length} expired grants unrevoked`);
      return;
    }
    await this.revokeEach(expired);
  }

  async revokeActiveForZone(zoneId: string): Promise<void> {
    const active = await this.grants.findActiveByZone(zoneId);
    if (isPlanMode(this.config)) {
      if (active.length > 0) this.logger.log(`Plan mode: kept the ${active.length} active grants of zone ${zoneId}`);
      return;
    }
    await this.revokeEach(active);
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
