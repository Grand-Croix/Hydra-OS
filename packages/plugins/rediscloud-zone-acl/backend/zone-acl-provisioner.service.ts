import { getPluginConfigToken, PLUGIN_REQUEST_CONTEXT, type PluginRequestContext } from '@hydrahost/plugin-sdk';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';

import type { RedisCloudZoneAclConfig, ZoneAclCredential } from '../schemas';
import { aclUserName, generateEncryptionKey, generateSpokePassword, zoneAclRuleCommands } from './credentials';
import { unwrapSecret, wrapSecret } from './crypto';
import { RedisCloudApiClient } from './rediscloud-api-client';
import { ZoneAclLedgerRepository } from './zone-acl-ledger.repository';

const REDISCLOUD_ZONE_ACL_CONFIG_TOKEN = getPluginConfigToken('rediscloud-zone-acl');

export interface ZoneAclProvisionTarget {
  subscriptionId: number;
  databaseId: number;
}

@Injectable()
export class ZoneAclProvisionerService {
  private readonly logger = new Logger(ZoneAclProvisionerService.name);

  constructor(
    @Inject(RedisCloudApiClient) private readonly client: RedisCloudApiClient,
    @Inject(ZoneAclLedgerRepository) private readonly ledger: ZoneAclLedgerRepository,
    @Inject(REDISCLOUD_ZONE_ACL_CONFIG_TOKEN) private readonly config: RedisCloudZoneAclConfig,
    @Inject(PLUGIN_REQUEST_CONTEXT) private readonly ctx: PluginRequestContext,
  ) {}

  async resolveTarget(): Promise<ZoneAclProvisionTarget> {
    const subscription = await this.client.resolveSubscription(this.config.subscriptionName);
    const databaseId = await this.client.resolveDatabaseId(subscription, this.config.databaseName);
    return { subscriptionId: subscription.id, databaseId };
  }

  async provisionZone(zoneId: string, target?: ZoneAclProvisionTarget): Promise<void> {
    try {
      const existing = await this.ledger.findByZoneId(zoneId);
      if (existing?.state === 'active') {
        return;
      }

      const { subscriptionId, databaseId } = target ?? (await this.resolveTarget());

      const password = generateSpokePassword();
      const encKey = generateEncryptionKey();
      const name = aclUserName(zoneId);

      let ruleId: number | undefined;
      let roleId: number | undefined;
      let userId: number | undefined;
      try {
        ruleId = await this.client.createAclRule(name, zoneAclRuleCommands(zoneId));
        roleId = await this.client.createAclRole(name, name, subscriptionId, databaseId);
        userId = await this.client.createAclUser(name, name, password);

        await this.ledger.upsertProvisioned({
          zoneId,
          userId: String(userId),
          roleId: String(roleId),
          ruleId: String(ruleId),
          wrappedPassword: wrapSecret(this.config.kek, zoneId, 'password', password),
          wrappedEncKey: wrapSecret(this.config.kek, zoneId, 'encKey', encKey),
        });
      } catch (error) {
        await this.compensatePartialProvision(zoneId, { ruleId, roleId, userId });
        throw error;
      }

      this.logger.log(`Provisioned RedisCloud ACL for zone ${zoneId} as ${name}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to provision RedisCloud ACL for zone ${zoneId}: ${message}`);
    }
  }

  private async compensatePartialProvision(
    zoneId: string,
    created: { ruleId?: number; roleId?: number; userId?: number },
  ): Promise<void> {
    for (const step of [
      { id: created.userId, remove: (id: number) => this.client.deleteAclUser(id) },
      { id: created.roleId, remove: (id: number) => this.client.deleteAclRole(id) },
      { id: created.ruleId, remove: (id: number) => this.client.deleteAclRule(id) },
    ]) {
      if (step.id === undefined) continue;
      try {
        await step.remove(step.id);
      } catch (error) {
        this.logger.warn(
          `Failed to clean up partial RedisCloud ACL for zone ${zoneId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  async deactivateZone(zoneId: string): Promise<void> {
    try {
      const existing = await this.ledger.findByZoneId(zoneId);
      if (!existing || existing.state !== 'active') {
        return;
      }

      if (existing.userId !== null) {
        await this.client.deleteAclUser(Number(existing.userId));
      }
      if (existing.roleId !== null) {
        await this.client.deleteAclRole(Number(existing.roleId));
      }
      if (existing.ruleId !== null) {
        await this.client.deleteAclRule(Number(existing.ruleId));
      }

      await this.ledger.markTornDown(zoneId);
      this.logger.log(`Tore down RedisCloud ACL for zone ${zoneId}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to deactivate RedisCloud ACL for zone ${zoneId}: ${message}`);
    }
  }

  async fetchCredential(zoneId: string): Promise<ZoneAclCredential> {
    const existing = await this.ledger.findByZoneId(zoneId);
    if (
      !existing ||
      existing.state !== 'active' ||
      existing.wrappedPassword === null ||
      existing.wrappedEncKey === null
    ) {
      throw new NotFoundException(`No active RedisCloud ACL credential for zone ${zoneId}`);
    }

    this.logger.log(
      `RedisCloud ACL credential disclosed for zone ${zoneId} to operator ${this.ctx.userId} <${this.ctx.email}> via ${this.ctx.authType}`,
    );

    return {
      zoneId,
      userName: aclUserName(zoneId),
      password: unwrapSecret(this.config.kek, zoneId, 'password', existing.wrappedPassword),
      encryptionKey: unwrapSecret(this.config.kek, zoneId, 'encKey', existing.wrappedEncKey),
    };
  }
}
