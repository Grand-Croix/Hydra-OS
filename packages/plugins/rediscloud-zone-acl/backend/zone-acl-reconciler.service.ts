import { PLUGIN_PRISMA_CLIENT } from '@hydrahost/plugin-sdk';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { PrismaClient } from '@repo/database';

import type { ReconcileResult } from '../schemas';
import { ZoneAclLedgerRepository } from './zone-acl-ledger.repository';
import { ZoneAclProvisionerService } from './zone-acl-provisioner.service';

@Injectable()
export class ZoneAclReconciler {
  private readonly logger = new Logger(ZoneAclReconciler.name);

  constructor(
    @Inject(PLUGIN_PRISMA_CLIENT) private readonly db: PrismaClient,
    @Inject(ZoneAclProvisionerService) private readonly provisioner: ZoneAclProvisionerService,
    @Inject(ZoneAclLedgerRepository) private readonly repository: ZoneAclLedgerRepository,
  ) {}

  async reconcile(): Promise<ReconcileResult> {
    const createdZoneIds: string[] = [];
    const deactivatedZoneIds: string[] = [];
    const errors: { zoneId: string; message: string }[] = [];

    const zones = await this.db.zone.findMany({ where: { deletedAt: null }, select: { id: true } });
    const activeZoneIds = new Set(zones.map((zone) => zone.id));

    const ledger = await this.repository.listAll();
    const alreadyActive = new Set(ledger.filter((row) => row.state === 'active').map((row) => row.zoneId));

    for (const zone of zones) {
      try {
        await this.provisioner.provisionZone(zone.id);
        if (!alreadyActive.has(zone.id)) createdZoneIds.push(zone.id);
      } catch (error) {
        errors.push({ zoneId: zone.id, message: error instanceof Error ? error.message : String(error) });
      }
    }

    for (const zoneId of alreadyActive) {
      if (activeZoneIds.has(zoneId)) continue;
      try {
        await this.provisioner.deactivateZone(zoneId);
        deactivatedZoneIds.push(zoneId);
      } catch (error) {
        errors.push({ zoneId, message: error instanceof Error ? error.message : String(error) });
      }
    }

    return { createdZoneIds, deactivatedZoneIds, errors };
  }

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async scheduledReconcile(): Promise<void> {
    try {
      const result = await this.reconcile();
      this.logger.log(
        `RedisCloud zone-ACL reconcile: created=${result.createdZoneIds.length} deactivated=${result.deactivatedZoneIds.length} errors=${result.errors.length}`,
      );
    } catch (error) {
      this.logger.warn(
        `RedisCloud zone-ACL scheduled reconcile failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
