import {
  getPluginConfigToken,
  PLUGIN_REQUEST_CONTEXT,
  PLUGIN_SEALED_SECRETS,
  type PluginRequestContext,
  type PluginSealedSecrets,
  type PluginSecretActor,
} from '@hydrahost/plugin-sdk';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DeviceSecretKind, ZoneSecretPurpose } from '@repo/database';
import { zoneIdFromAclUsername } from '@repo/utils';

import type { RedisCloudZoneAclConfig, ZoneAclCredential } from '../schemas';
import {
  aclUserName,
  generateEncryptionKey,
  generateSpokePassword,
  spokeRedisUrl,
  zoneAclRuleCommands,
} from './credentials';
import { unwrapSecret, wrapSecret } from './crypto';
import {
  type DatabaseRef,
  RedisCloudApiClient,
  RedisCloudDatabaseNotActiveError,
  type ResolvedDatabase,
} from './rediscloud-api-client';
import type { AclRole, AclRule, AclUser } from './rediscloud-api.schemas';
import { isPlanMode } from './rediscloud-mode';
import { ZoneAclLedgerRepository } from './zone-acl-ledger.repository';
import type { LedgerRow } from './zone-acl-ledger.schemas';

const REDISCLOUD_ZONE_ACL_CONFIG_TOKEN = getPluginConfigToken('rediscloud-zone-acl');

const TARGET_CACHE_TTL_MS = 10 * 60 * 1000;

export type ZoneAclProvisionTarget = DatabaseRef & Pick<ResolvedDatabase, 'publicEndpoint' | 'tls'>;

export type ZoneAclProvisionOutcome = 'created' | 'adopted' | 'unchanged';

export type EnsureZoneSecretOutcome = 'written' | 'unchanged' | 'no_credential' | 'planned';

export interface ExistingZoneAcl {
  userId?: number;
  roleId?: number;
  ruleId?: number;
  roleDatabases?: { subscriptionId: number; databaseId: number }[];
}

function optionalId(id: string | null): number | undefined {
  return id === null ? undefined : Number(id);
}

@Injectable()
export class ZoneAclProvisionerService {
  private readonly logger = new Logger(ZoneAclProvisionerService.name);

  private cachedTarget: { value: ZoneAclProvisionTarget; expiresAt: number } | null = null;

  constructor(
    @Inject(RedisCloudApiClient) private readonly client: RedisCloudApiClient,
    @Inject(ZoneAclLedgerRepository) private readonly ledger: ZoneAclLedgerRepository,
    @Inject(REDISCLOUD_ZONE_ACL_CONFIG_TOKEN) private readonly config: RedisCloudZoneAclConfig,
    @Inject(PLUGIN_REQUEST_CONTEXT) private readonly ctx: PluginRequestContext,
    @Inject(PLUGIN_SEALED_SECRETS) private readonly secrets: PluginSealedSecrets,
  ) {}

  async resolveTarget(): Promise<ZoneAclProvisionTarget> {
    if (this.cachedTarget !== null && this.cachedTarget.expiresAt > Date.now()) {
      return this.cachedTarget.value;
    }
    const subscription = await this.client.resolveSubscription(this.config.subscriptionName);
    const database = await this.client.resolveDatabase(subscription, this.config.databaseName);
    const value: ZoneAclProvisionTarget = {
      subscriptionId: subscription.id,
      databaseId: database.databaseId,
      planType: subscription.planType,
      publicEndpoint: database.publicEndpoint,
      tls: database.tls,
    };
    this.cachedTarget = { value, expiresAt: Date.now() + TARGET_CACHE_TTL_MS };
    return value;
  }

  private planned(action: string): boolean {
    if (!isPlanMode(this.config)) return false;
    this.logger.log(`Plan mode: would ${action}, sent none of its writes`);
    return true;
  }

  async databaseStatus(): Promise<string> {
    return this.client.getDatabaseStatus(await this.resolveTarget());
  }

  // ACL names are account-wide, so a prior run or a zone-service-managed ACL can precede us.
  async listExistingZoneAcls(): Promise<Map<string, ExistingZoneAcl>> {
    const [users, roles, rules] = await Promise.all([
      this.client.listAclUsers(),
      this.client.listAclRoles(),
      this.client.listAclRules(),
    ]);
    const existing = new Map<string, ExistingZoneAcl>();
    const collect = <R extends AclUser | AclRole | AclRule>(
      resources: R[],
      fields: (resource: R, zoneId: string) => ExistingZoneAcl,
    ): void => {
      for (const resource of resources) {
        const zoneId = zoneIdFromAclUsername(resource.name);
        if (zoneId === null) continue;
        existing.set(zoneId, { ...existing.get(zoneId), ...fields(resource, zoneId) });
      }
    };
    collect(users, (user) => ({ userId: user.id }));
    collect(roles, (role) => ({
      roleId: role.id,
      roleDatabases: role.redisRules.flatMap((rule) =>
        rule.databases.map(({ subscriptionId, databaseId }) => ({ subscriptionId, databaseId })),
      ),
    }));
    collect(rules, (rule) => ({ ruleId: rule.id }));
    return existing;
  }

  async provisionZone(
    zoneId: string,
    existing: ExistingZoneAcl = {},
    signal?: AbortSignal,
  ): Promise<ZoneAclProvisionOutcome> {
    try {
      const row = await this.ledger.findByZoneId(zoneId);
      if (row?.state === 'active') {
        return 'unchanged';
      }

      const target = await this.resolveTarget();
      if (existing.roleId !== undefined) {
        this.assertRoleBoundToTarget(zoneId, existing.roleDatabases ?? [], target);
      }
      if (row?.state === 'pending') {
        await this.resumePendingAcl(row, existing, target, signal);
        return 'created';
      }
      if (existing.userId !== undefined) {
        await this.adoptZone(zoneId, existing);
        return 'adopted';
      }
      await this.createMissingAcl(zoneId, existing, target, signal);
      return 'created';
    } catch (error) {
      if (error instanceof RedisCloudDatabaseNotActiveError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to provision RedisCloud ACL for zone ${zoneId}: ${message}`);
    }
  }

  private assertRoleBoundToTarget(
    zoneId: string,
    roleDatabases: NonNullable<ExistingZoneAcl['roleDatabases']>,
    target: ZoneAclProvisionTarget,
  ): void {
    const bound = roleDatabases.some(
      (database) => database.subscriptionId === target.subscriptionId && database.databaseId === target.databaseId,
    );
    if (!bound) {
      const databases = roleDatabases.map((database) => `${database.subscriptionId}/${database.databaseId}`).join(',');
      throw new Error(
        `RedisCloud ACL role ${aclUserName(zoneId)} is bound to ${databases || 'no database'}, not ${target.subscriptionId}/${target.databaseId}; resolve it in RedisCloud before it can be provisioned`,
      );
    }
  }

  // Adopting rotates nothing: the role is already bound to this target (checked by the caller),
  // so the existing credential (wherever it lives) keeps working untouched.
  private async adoptZone(zoneId: string, existing: ExistingZoneAcl): Promise<void> {
    const { userId, roleId, ruleId } = existing;
    if (userId === undefined || roleId === undefined || ruleId === undefined) {
      throw new Error(
        `RedisCloud has user ${userId ?? '-'} for zone ${zoneId} without its role (${roleId ?? '-'}) or rule (${ruleId ?? '-'}); resolve it in RedisCloud before it can be provisioned`,
      );
    }
    if (this.planned(`adopt the RedisCloud ACL of zone ${zoneId}`)) return;
    await this.ledger.upsertProvisioned({
      zoneId,
      userId: String(userId),
      roleId: String(roleId),
      ruleId: String(ruleId),
      wrappedPassword: null,
      wrappedEncKey: null,
    });
    this.logger.log(`Adopted existing RedisCloud ACL for zone ${zoneId} as ${aclUserName(zoneId)}`);
  }

  private async ensureRuleAndRole(
    zoneId: string,
    existing: ExistingZoneAcl,
    target: ZoneAclProvisionTarget,
    signal?: AbortSignal,
  ): Promise<{ ruleId: number; roleId: number }> {
    const name = aclUserName(zoneId);
    const ruleId = existing.ruleId ?? (await this.client.createAclRule(name, zoneAclRuleCommands(zoneId)));
    const roleId = existing.roleId ?? (await this.client.createAclRole(name, name, target, signal));
    return { ruleId, roleId };
  }

  private async createMissingAcl(
    zoneId: string,
    existing: ExistingZoneAcl,
    target: ZoneAclProvisionTarget,
    signal?: AbortSignal,
  ): Promise<void> {
    if (this.planned(`provision the RedisCloud ACL of zone ${zoneId}`)) return;
    const name = aclUserName(zoneId);
    const { ruleId, roleId } = await this.ensureRuleAndRole(zoneId, existing, target, signal);
    const password = generateSpokePassword();
    const credential = {
      wrappedPassword: wrapSecret(this.config.kek, zoneId, 'password', password),
      wrappedEncKey: wrapSecret(this.config.kek, zoneId, 'encKey', generateEncryptionKey()),
    };

    const recorded = await this.ledger.upsertPending({
      zoneId,
      roleId: String(roleId),
      ruleId: String(ruleId),
      ...credential,
    });
    if (!recorded) {
      throw new Error(`the ledger row for zone ${zoneId} changed while its ACL was being provisioned`);
    }

    const userId = await this.client.createAclUser(name, name, password, target, signal);
    await this.ledger.upsertProvisioned({
      zoneId,
      userId: String(userId),
      roleId: String(roleId),
      ruleId: String(ruleId),
      ...credential,
    });

    const resumed = existing.ruleId !== undefined || existing.roleId !== undefined;
    this.logger.log(`${resumed ? 'Completed' : 'Provisioned'} RedisCloud ACL for zone ${zoneId} as ${name}`);
  }

  private async resumePendingAcl(
    row: LedgerRow,
    existing: ExistingZoneAcl,
    target: ZoneAclProvisionTarget,
    signal?: AbortSignal,
  ): Promise<void> {
    const { zoneId, wrappedPassword, wrappedEncKey } = row;
    if (wrappedPassword === null || wrappedEncKey === null) {
      throw new Error(
        `pending ledger row for zone ${zoneId} has no stored credential; tear the zone down and provision it again`,
      );
    }
    if (this.planned(`finish the pending RedisCloud ACL of zone ${zoneId}`)) return;
    const name = aclUserName(zoneId);
    const password = unwrapSecret(this.config.kek, zoneId, 'password', wrappedPassword);
    const { ruleId, roleId } = await this.ensureRuleAndRole(zoneId, existing, target, signal);

    if (existing.userId !== undefined) {
      await this.client.updateAclUser(existing.userId, name, password, target, signal);
    }
    const userId = existing.userId ?? (await this.client.createAclUser(name, name, password, target, signal));
    await this.ledger.upsertProvisioned({
      zoneId,
      userId: String(userId),
      roleId: String(roleId),
      ruleId: String(ruleId),
      wrappedPassword,
      wrappedEncKey,
    });

    this.logger.log(
      `Finished pending RedisCloud ACL for zone ${zoneId} as ${name}, ${
        existing.userId === undefined ? 'creating the user' : "resetting the existing user's password"
      } with the stored credential`,
    );
  }

  async deactivateZone(zoneId: string, signal?: AbortSignal): Promise<void> {
    try {
      const row = await this.ledger.findByZoneId(zoneId);
      if (!row || row.state === 'torn_down') {
        return;
      }

      const { userId, roleId, ruleId } =
        row.state === 'pending'
          ? ((await this.listExistingZoneAcls()).get(zoneId) ?? {})
          : { userId: optionalId(row.userId), roleId: optionalId(row.roleId), ruleId: optionalId(row.ruleId) };
      if (this.planned(`tear down the RedisCloud ACL of zone ${zoneId}`)) return;
      if (userId !== undefined || roleId !== undefined) {
        const target = await this.resolveTarget();
        if (userId !== undefined) {
          await this.client.deleteAclUser(userId, target, signal);
        }
        if (roleId !== undefined) {
          await this.client.deleteAclRole(roleId, target, signal);
        }
      }
      if (ruleId !== undefined) {
        await this.client.deleteAclRule(ruleId);
      }

      await this.ledger.markTornDown(zoneId);
      this.logger.log(`Tore down RedisCloud ACL for zone ${zoneId}`);
    } catch (error) {
      if (error instanceof RedisCloudDatabaseNotActiveError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to deactivate RedisCloud ACL for zone ${zoneId}: ${message}`);
    }
  }

  async fetchCredential(zoneId: string): Promise<ZoneAclCredential> {
    const existing = await this.ledger.findByZoneId(zoneId);
    if (existing?.state === 'pending') {
      throw new NotFoundException(
        `The RedisCloud ACL credential for zone ${zoneId} is not ready; its provisioning has not finished`,
      );
    }
    const credential = await this.loadActiveCredential(zoneId);
    if (credential === null) {
      throw new NotFoundException(`No active RedisCloud ACL credential for zone ${zoneId}`);
    }

    this.logger.log(
      `RedisCloud ACL credential disclosed for zone ${zoneId} to operator ${this.ctx.userId} <${this.ctx.email}> via ${this.ctx.authType}`,
    );

    return credential;
  }

  /** Writes the zone's RedisCloud ACL credential as a `REDISCLOUD_ZONE_ACL` zone secret, get-or-create.
   * `no_credential` (not an error) covers an adopted zone, whose password boss never learned. */
  async ensureZoneSecret(zoneId: string, actor: PluginSecretActor): Promise<EnsureZoneSecretOutcome> {
    const credential = await this.loadActiveCredential(zoneId);
    if (credential === null) {
      return 'no_credential';
    }
    if (this.planned(`write the RedisCloud zone secret of zone ${zoneId}`)) return 'planned';
    const target = await this.resolveTarget();
    const written = await this.secrets.writeZoneSecret({
      zoneId,
      purpose: ZoneSecretPurpose.REDISCLOUD_ZONE_ACL,
      kind: DeviceSecretKind.USER,
      secret: {
        redis_url: spokeRedisUrl(target, zoneId, credential.password),
        prefix: zoneId,
        encryption_key: credential.encryptionKey,
      },
      ifAbsent: true,
      actor,
    });
    if (written.created) {
      this.logger.log(`Wrote the RedisCloud zone secret for zone ${zoneId} (v${written.version.version})`);
    }
    return written.created ? 'written' : 'unchanged';
  }

  private async loadActiveCredential(zoneId: string): Promise<ZoneAclCredential | null> {
    const existing = await this.ledger.findByZoneId(zoneId);
    if (
      !existing ||
      existing.state !== 'active' ||
      existing.wrappedPassword === null ||
      existing.wrappedEncKey === null
    ) {
      return null;
    }
    return {
      zoneId,
      userName: aclUserName(zoneId),
      password: unwrapSecret(this.config.kek, zoneId, 'password', existing.wrappedPassword),
      encryptionKey: unwrapSecret(this.config.kek, zoneId, 'encKey', existing.wrappedEncKey),
    };
  }
}
