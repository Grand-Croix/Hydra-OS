import { Inject, Injectable, Logger } from '@nestjs/common';
import { StackProvisioningStatus } from '@repo/database';
import { type AllocationEvent, consoleLogger, type Dispatcher, StackEngine } from '@repo/stack-core';
import type { Redis } from 'ioredis';
import { getErrorMessage } from 'src/common/error-utils';
import { REDIS_CLIENT } from 'src/common/redis';
import { PrismaClient } from 'src/prisma/prisma.client';

import { OrgDeviceAllocator } from './org-device-allocator';
import { PrismaStackStore } from './prisma-stack-store';
import { dropGraphSnapshot, toGraphBody, writeGraphSnapshot } from './stack-graph';
import { StackProvisioningService } from './stack-provisioning.service';
import { toStackPhase } from './stack.phase';
import { STACK_DISPATCHER } from './stack.tokens';

export class NotStackLeaderError extends Error {
  constructor() {
    super('the stack reconcile engine is active only on the leader replica');
    this.name = 'NotStackLeaderError';
  }
}

// Only the elected leader holds an engine; other replicas serve reads from the
// Redis graph snapshots and the Postgres `phase` column.
@Injectable()
export class StackEngineService {
  private readonly log = new Logger(StackEngineService.name);
  private engineInstance: StackEngine | null = null;

  constructor(
    private readonly store: PrismaStackStore,
    private readonly allocator: OrgDeviceAllocator,
    private readonly prisma: PrismaClient,
    private readonly provisioning: StackProvisioningService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(STACK_DISPATCHER) private readonly dispatcher: Dispatcher,
  ) {}

  get isLeader(): boolean {
    return this.engineInstance !== null;
  }

  private require(): StackEngine {
    if (!this.engineInstance) throw new NotStackLeaderError();
    return this.engineInstance;
  }

  async becomeLeader(): Promise<void> {
    if (this.engineInstance) return;
    const engine = new StackEngine({
      dispatcher: this.dispatcher,
      store: this.store,
      inventoryClient: this.allocator,
      allocator: this.allocator,
      logger: consoleLogger,
      onAllocate: (e) => void this.onAllocate(e),
      observeExternalStatus: false,
    });
    await engine.init();
    this.engineInstance = engine;
    this.log.log('became stack reconcile leader; engine initialized');
  }

  resignLeader(): void {
    if (!this.engineInstance) return;
    this.engineInstance = null;
    this.log.log('resigned stack reconcile leadership; engine released');
  }

  /**
   * Enacts control intent written by any replica (create, delete, pause/resume
   * columns) onto the leader's engine. Idempotent; runs every tick.
   */
  async reconcileControlState(): Promise<void> {
    const engine = this.require();
    for (const doc of await this.store.loadStacks()) {
      const uid = doc.metadata.uid;
      if (uid && !engine.has(uid)) {
        try {
          await engine.submit(doc);
        } catch (error) {
          this.log.error(`admit failed for ${uid}: ${getErrorMessage(error)}`);
        }
      }
    }
    const rows = await this.prisma.stack.findMany({
      select: { id: true, organizationId: true, paused: true, deletedAt: true },
    });
    for (const row of rows) {
      if (!engine.has(row.id)) continue;
      if (row.deletedAt) {
        await engine
          .remove(row.id)
          .catch((error: unknown) => this.log.error(`teardown failed for ${row.id}: ${getErrorMessage(error)}`));
        await this.provisioning
          .releaseStackHosts(row.id, row.organizationId)
          .catch((error: unknown) => this.log.error(`releasing hosts for ${row.id} failed: ${getErrorMessage(error)}`));
        await dropGraphSnapshot(this.redis, row.organizationId, row.id).catch(() => undefined);
        continue;
      }
      const paused = engine.graph(row.id)?.phase === 'Paused';
      if (row.paused && !paused) await engine.pause(row.id);
      else if (!row.paused && paused) await engine.resume(row.id);
    }
  }

  async tickAndSync(): Promise<void> {
    const engine = this.require();
    await engine.tick();
    for (const s of engine.list()) await this.syncStackState(s.tenant, s.uid);
  }

  private async syncStackState(organizationId: string, uid: string): Promise<void> {
    const graph = this.require().graph(uid);
    if (!graph) return;
    await this.prisma.stack.updateMany({
      where: { id: uid, deletedAt: null },
      data: { phase: toStackPhase(graph.phase) },
    });
    await writeGraphSnapshot(this.redis, organizationId, uid, toGraphBody(graph)).catch((error: unknown) =>
      this.log.error(`graph snapshot write failed for ${uid}: ${getErrorMessage(error)}`),
    );
  }

  // Records the binding only; provisioning the bound Server is not wired yet.
  private async onAllocate(e: AllocationEvent): Promise<void> {
    if (!this.engineInstance) return;
    try {
      await this.prisma.stackProvisioning.upsert({
        where: { stackId_hostId: { stackId: e.stackUid, hostId: e.deviceId } },
        create: {
          stackId: e.stackUid,
          hostId: e.deviceId,
          serverId: e.deviceId,
          requestId: `${e.stackUid}:${e.deviceId}`,
          status: StackProvisioningStatus.requested,
        },
        update: { serverId: e.deviceId, status: StackProvisioningStatus.requested },
      });
      this.log.log(`allocation recorded: stack=${e.stackName} device=${e.deviceId} role=${e.role}`);
    } catch (error) {
      this.log.error(`failed to record allocation for ${e.deviceId}: ${getErrorMessage(error)}`);
    }
  }
}
