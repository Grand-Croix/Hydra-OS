import { getPluginConfigToken, PLUGIN_PRISMA_CLIENT, type PluginSecretActor } from '@hydrahost/plugin-sdk';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@repo/database';
import { getErrorMessage } from '@repo/utils';

import type { ReconcileResult, RedisCloudZoneAclConfig, Run } from '../schemas';
import { RedisCloudDatabaseNotActiveError } from './rediscloud-api-client';
import { ZoneAclLedgerRepository } from './zone-acl-ledger.repository';
import {
  ZoneAclProvisionerService,
  type ExistingZoneAcl,
  type ZoneAclProvisionTarget,
} from './zone-acl-provisioner.service';

const REDISCLOUD_ZONE_ACL_CONFIG_TOKEN = getPluginConfigToken('rediscloud-zone-acl');

export type ReconcileProgress = Pick<Run, 'phase' | 'done' | 'total'>;

// Thrown instead of the normal result when a run is asked to stop (cancel, or the run service
// lost its lock); `partial` is what finished before the stop so the caller can still record it.
export class ReconcileStoppedError extends Error {
  constructor(
    message: string,
    readonly partial: ReconcileResult,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export interface ReconcileOptions {
  /** Limits the pass to one zone's provisioning; teardown of deleted zones only runs over every zone, so it is skipped. */
  zoneId?: string;
  onProgress?: (progress: ReconcileProgress) => Promise<void>;
  signal?: AbortSignal;
  /** Attributes the zone-secret write to a real identity; omitted skips the `secret` phase
   * entirely (the nightly cron and the `zone.created` path have no actor to supply). */
  actor?: PluginSecretActor;
}

@Injectable()
export class ZoneAclReconciler {
  constructor(
    @Inject(PLUGIN_PRISMA_CLIENT) private readonly db: PrismaClient,
    @Inject(ZoneAclProvisionerService) private readonly provisioner: ZoneAclProvisionerService,
    @Inject(ZoneAclLedgerRepository) private readonly repository: ZoneAclLedgerRepository,
    @Inject(REDISCLOUD_ZONE_ACL_CONFIG_TOKEN) private readonly config: RedisCloudZoneAclConfig,
  ) {}

  async reconcile(options: ReconcileOptions = {}): Promise<ReconcileResult> {
    const createdZoneIds: string[] = [];
    const adoptedZoneIds: string[] = [];
    const deactivatedZoneIds: string[] = [];
    const errors: { zoneId: string; message: string }[] = [];
    const result = (): ReconcileResult => ({
      createdZoneIds: [...createdZoneIds],
      adoptedZoneIds: [...adoptedZoneIds],
      deactivatedZoneIds: [...deactivatedZoneIds],
      mode: this.config.mode,
      errors: [...errors],
    });
    const stopIfAborted = (): void => {
      if (options.signal?.aborted) {
        throw new ReconcileStoppedError(getErrorMessage(options.signal.reason), result());
      }
    };
    const report = async (progress: ReconcileProgress): Promise<void> => {
      stopIfAborted();
      try {
        await options.onProgress?.(progress);
      } catch (error) {
        throw new ReconcileStoppedError(getErrorMessage(error), result(), { cause: error });
      }
    };

    // Once blocked, skip every remaining zone without another call instead of repeating the wait.
    let databaseBlocked: string | null = null;
    const changeAcl = async (zoneId: string, change: () => Promise<void>): Promise<void> => {
      if (databaseBlocked !== null) {
        errors.push({ zoneId, message: databaseBlocked });
        return;
      }
      try {
        await change();
      } catch (error) {
        stopIfAborted();
        const message = getErrorMessage(error);
        if (error instanceof RedisCloudDatabaseNotActiveError) {
          databaseBlocked = `Skipped: ${message}`;
        }
        errors.push({ zoneId, message });
      }
    };

    const zones = await this.db.zone.findMany({
      where: { deletedAt: null, ...(options.zoneId ? { id: options.zoneId } : {}) },
      select: { id: true },
    });
    const activeZoneIds = new Set(zones.map((zone) => zone.id));

    const ledger = await this.repository.listAll();
    const alreadyActive = new Set(ledger.filter((row) => row.state === 'active').map((row) => row.zoneId));
    const tracked = ledger.filter((row) => row.state !== 'torn_down').map((row) => row.zoneId);

    const pendingZones = zones.filter((zone) => !alreadyActive.has(zone.id));
    await report({ phase: 'provision', done: 0, total: pendingZones.length });

    let target: ZoneAclProvisionTarget | null = null;
    if (pendingZones.length > 0) {
      try {
        target = await this.provisioner.resolveTarget();
      } catch (error) {
        const message = getErrorMessage(error);
        for (const zone of pendingZones) errors.push({ zoneId: zone.id, message });
      }
    }

    const existingAcls: Map<string, ExistingZoneAcl> | null =
      target === null
        ? null
        : await this.provisioner.listExistingZoneAcls().catch((error: unknown) => {
            const message = getErrorMessage(error);
            for (const zone of pendingZones) errors.push({ zoneId: zone.id, message });
            return null;
          });

    if (existingAcls !== null) {
      for (const [index, zone] of pendingZones.entries()) {
        await changeAcl(zone.id, async () => {
          const outcome = await this.provisioner.provisionZone(zone.id, existingAcls.get(zone.id), options.signal);
          if (outcome === 'created') createdZoneIds.push(zone.id);
          if (outcome === 'adopted') adoptedZoneIds.push(zone.id);
        });
        await report({ phase: 'provision', done: index + 1, total: pendingZones.length });
      }
    }

    // Every live zone in scope (a real backfill, not just this pass — ensureZoneSecret is
    // get-or-create), only with an actor; `no_credential` (e.g. adopted) is not an error.
    if (options.actor !== undefined) {
      const actor = options.actor;
      // `zones`/`activeZoneIds` are already scoped to options.zoneId by the query above.
      const secretZoneIds = [...activeZoneIds];
      await report({ phase: 'secret', done: 0, total: secretZoneIds.length });
      for (const [index, zoneId] of secretZoneIds.entries()) {
        await changeAcl(zoneId, () => this.provisioner.ensureZoneSecret(zoneId, actor).then(() => undefined));
        await report({ phase: 'secret', done: index + 1, total: secretZoneIds.length });
      }
    }

    if (!options.zoneId) {
      const goneZoneIds = tracked.filter((zoneId) => !activeZoneIds.has(zoneId));
      await report({ phase: 'teardown', done: 0, total: goneZoneIds.length });
      for (const [index, zoneId] of goneZoneIds.entries()) {
        await changeAcl(zoneId, async () => {
          await this.provisioner.deactivateZone(zoneId, options.signal);
          deactivatedZoneIds.push(zoneId);
        });
        await report({ phase: 'teardown', done: index + 1, total: goneZoneIds.length });
      }
    }

    return result();
  }
}
