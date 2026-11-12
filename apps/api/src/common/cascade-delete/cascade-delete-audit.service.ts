import { ForbiddenException, Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database';
import { changelogCreateData } from '@repo/device-domain';
import type { ChangelogSnapshot, ChangelogTable } from '@repo/utils';
import { ContextService, type PermissionIntentHandle } from 'src/common/context/context.service';
import { EventLogService } from 'src/event-log/event-log.service';

export const DCIM_DELETE = 'dcim:delete';
export const IPAM_DELETE = 'ipam:delete';

export interface RemovedRecordRef {
  table: ChangelogTable;
  resource: 'dcim' | 'ipam';
  id: string;
  label: string | null;
}

export interface RemovedRecord extends RemovedRecordRef {
  before: ChangelogSnapshot;
  after: ChangelogSnapshot | null;
}

/** Gates a forced delete on every permission it needs and records each record it removes. */
@Injectable()
export class CascadeDeleteAudit {
  constructor(
    private readonly contextService: ContextService,
    private readonly eventLog: EventLogService,
  ) {}

  /** Checks every key before anything is removed; the handles are superseded by `recordEvents` once the cascade commits. */
  requirePermissions(permissionKeys: readonly string[]): PermissionIntentHandle[] {
    return [...new Set(permissionKeys)].flatMap((key) => {
      const [resource, action] = key.split(':');
      const handle = this.contextService.requirePermission(resource, action);
      return handle ? [handle] : [];
    });
  }

  /** In-transaction re-check against what the cascade actually found, without minting a second intent. */
  assertPermitted(permissionKeys: readonly string[]): void {
    const missing = permissionKeys.find((key) => {
      const [resource, action] = key.split(':');
      return !this.contextService.hasPermission(resource, action);
    });
    if (missing)
      throw new ForbiddenException(`You do not have permission to perform this action (requires ${missing})`);
  }

  async recordChangelog(tx: Prisma.TransactionClient, removed: readonly RemovedRecord[]): Promise<void> {
    const { actorId, actorType } = this.contextService.resolveActor();
    const attribution = { organizationId: this.contextService.organizationId, actorId, actorType };
    for (const record of removed) {
      await tx.changelog.create({
        data: changelogCreateData(record.table, record.id, record.before, record.after, attribution),
      });
    }
  }

  /** One ATOMIC row per removed record, so a failed write rolls the cascade back with it. */
  async recordEvents(
    tx: Prisma.TransactionClient,
    removed: readonly RemovedRecordRef[],
    root: RemovedRecordRef,
  ): Promise<void> {
    for (const record of removed) {
      await this.eventLog.recordInTransaction(tx, {
        organizationId: this.contextService.organizationId,
        tier: 'ACTIVITY',
        durability: 'ATOMIC',
        resource: record.resource,
        action: 'delete',
        actionKey: `${record.resource}.delete`,
        ...this.contextService.actorFields(),
        ...this.contextService.requestFields(),
        targetId: record.id,
        targetLabel: record.label,
        outcome: 'SUCCEEDED',
        requestId: this.contextService.requestId ?? null,
        metadata:
          record.id === root.id
            ? { recordType: record.table, forced: true }
            : { recordType: record.table, cascadeOf: root.id, cascadeOfType: root.table },
      });
    }
  }

  /** Called after the cascade commits: a rollback leaves the handles pending so the interceptor records the failure. */
  supersede(handles: readonly PermissionIntentHandle[]): void {
    this.contextService.finalizeIntents(handles);
  }
}
