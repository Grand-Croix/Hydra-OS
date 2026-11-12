import { randomUUID } from 'node:crypto';

import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ServerLifecycleStatus, StackPhase, type Stack as StackRow } from '@repo/database';
import { paginateQuery, type PaginatedResult, type PaginationQuery } from '@repo/database/pagination';
import { parseStack, validateStack } from '@repo/stack-core';
import { isRecord } from '@repo/utils';
import type { Redis } from 'ioredis';
import { load as loadYaml } from 'js-yaml';
import { ContextService } from 'src/common/context/context.service';
import { getErrorMessage } from 'src/common/error-utils';
import { REDIS_CLIENT } from 'src/common/redis';
import { PrismaClient } from 'src/prisma/prisma.client';
import { z } from 'zod';

import { LocalImageRefRefusedError, loadStackFromImage } from './oci-load';
import { PrismaStackStore } from './prisma-stack-store';
import { readGraphSnapshot } from './stack-graph';
import { stackPaginationConfig } from './stack.pagination';

interface SubmitBody {
  yaml?: string;
  image?: string;
  spec?: Record<string, unknown>;
  zoneId?: string;
}

const StackDocCountsSchema = z.object({
  spec: z
    .object({
      hosts: z.array(z.unknown()).optional(),
      roles: z.record(z.unknown()).optional(),
    })
    .optional(),
});

// Runs on every replica. Writes are durable intent (rows and columns) that the
// reconcile leader enacts on its engine, so any replica can serve any request.
@Injectable()
export class StackService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly context: ContextService,
    private readonly store: PrismaStackStore,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  async list(query: PaginationQuery): Promise<PaginatedResult<StackSummaryBody>> {
    const organizationId = this.context.organizationId;
    const result = await paginateQuery<StackRow>(this.prisma.stack, query, stackPaginationConfig, {
      where: { organizationId, deletedAt: null },
    });
    return { data: result.data.map((row) => toSummary(row)), meta: result.meta };
  }

  async getGraph(id: string): Promise<Record<string, unknown>> {
    const row = await this.own(id);
    const snapshot = await readGraphSnapshot(this.redis, row.organizationId, id);
    if (snapshot) return snapshot;
    return { id: row.id, name: row.name, phase: row.phase, converged: row.phase === StackPhase.Fulfilled };
  }

  async validate(body: SubmitBody): Promise<{ ok: boolean; errors: string[]; warnings: string[] }> {
    const spec = this.injectTenant(await this.resolveSpec(body), body.zoneId);
    let result: { ok: boolean; errors: string[]; warnings: string[] };
    try {
      result = validateStack(parseStack(spec));
    } catch (error) {
      return { ok: false, errors: [`structural: ${getErrorMessage(error)}`], warnings: [] };
    }
    const zoneErr = await this.zoneError(spec);
    if (zoneErr) return { ok: false, errors: [...result.errors, zoneErr], warnings: result.warnings };
    return result;
  }

  async create(body: SubmitBody): Promise<Record<string, unknown>> {
    const spec = this.injectTenant(await this.resolveSpec(body), body.zoneId);
    // Validated fully here so the leader never fails to admit the persisted row.
    let parsed: ReturnType<typeof parseStack>;
    try {
      parsed = parseStack(spec);
    } catch (error) {
      throw new BadRequestException(`structural: ${getErrorMessage(error)}`);
    }
    const result = validateStack(parsed);
    if (!result.ok) throw new BadRequestException(result.errors.join('; ') || 'invalid stack');

    const zoneErr = await this.zoneError(spec);
    if (zoneErr) throw new BadRequestException(zoneErr);

    const uid = randomUUID();
    parsed.metadata.uid = uid;
    await this.store.saveStack(parsed);
    return { id: uid, name: parsed.metadata.name, phase: StackPhase.Pending, converged: false };
  }

  // removed:true is optimistic; teardown runs on the leader's next tick.
  async remove(id: string): Promise<{ id: string; removed: boolean; degradedOnRemoval: boolean }> {
    await this.own(id);
    await this.prisma.stack.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } });
    return { id, removed: true, degradedOnRemoval: false };
  }

  async pause(id: string): Promise<{ id: string; phase: StackPhase; paused: boolean }> {
    await this.own(id);
    await this.prisma.stack.updateMany({ where: { id, deletedAt: null }, data: { paused: true } });
    return { id, phase: StackPhase.Paused, paused: true };
  }

  async resume(id: string): Promise<{ id: string; phase: StackPhase; paused: boolean }> {
    const row = await this.own(id);
    await this.prisma.stack.updateMany({ where: { id, deletedAt: null }, data: { paused: false } });
    return { id, phase: row.phase, paused: false };
  }

  async provisioning(id: string): Promise<{ entries: ProvisioningEntryBody[] }> {
    await this.own(id);
    const rows = await this.prisma.stackProvisioning.findMany({ where: { stackId: id }, orderBy: { hostId: 'asc' } });
    // The persisted status is write-once `requested`; the bound Server's lifecycle carries the real outcome.
    const serverIds = rows.map((p) => p.serverId).filter((s): s is string => s != null);
    const servers = serverIds.length
      ? await this.prisma.server.findMany({
          where: { id: { in: serverIds } },
          select: { id: true, lifecycleStatus: true },
        })
      : [];
    const lifecycleByServer = new Map(servers.map((s) => [s.id, s.lifecycleStatus]));
    return {
      entries: rows.map((p) => ({
        hostId: p.hostId,
        serverId: p.serverId,
        status: liveProvisioningStatus(p.status, p.serverId ? lifecycleByServer.get(p.serverId) : undefined),
        error: p.error,
        requestedAt: p.requestedAt.toISOString(),
        updatedAt: p.updatedAt?.toISOString() ?? null,
      })),
    };
  }

  private async own(id: string): Promise<StackRow> {
    const row = await this.prisma.stack.findFirst({
      where: { id, organizationId: this.context.organizationId, deletedAt: null },
    });
    if (!row) throw new NotFoundException('Stack not found');
    return row;
  }

  private async resolveSpec(body: SubmitBody): Promise<Record<string, unknown>> {
    if (body.spec) return body.spec;
    if (body.yaml) {
      const parsed = loadYaml(body.yaml);
      if (!isRecord(parsed)) throw new BadRequestException('yaml did not parse to an object');
      return parsed;
    }
    if (body.image) {
      try {
        const doc = await loadStackFromImage(body.image);
        if (!isRecord(doc)) throw new Error('image stack.yaml did not parse to an object');
        return doc;
      } catch (error) {
        if (error instanceof LocalImageRefRefusedError) throw new ForbiddenException(error.message);
        throw new BadRequestException(`could not load stack from image: ${getErrorMessage(error)}`);
      }
    }
    throw new BadRequestException('supply exactly one of yaml, image, or spec');
  }

  // A zoneId override wins over the spec's metadata.datacenter, so an OCI image can be placed without editing it.
  private injectTenant(spec: Record<string, unknown>, zoneId?: string): Record<string, unknown> {
    const base = isRecord(spec.metadata) ? spec.metadata : {};
    const metadata: Record<string, unknown> = { ...base, tenant: this.context.organizationId };
    if (zoneId) metadata.datacenter = zoneId;
    return { ...spec, metadata };
  }

  // metadata.datacenter becomes the Stack.zoneId FK; checking it here turns an opaque FK 500 into a 400.
  private async zoneError(spec: Record<string, unknown>): Promise<string | null> {
    const metadata = isRecord(spec.metadata) ? spec.metadata : {};
    const zoneId = metadata.datacenter;
    if (zoneId == null || zoneId === '') return null;
    if (typeof zoneId !== 'string') return 'metadata.datacenter must be a zone id (string)';
    const zone = await this.prisma.zone.findUnique({
      where: { id: zoneId },
      select: { organizationId: true, deletedAt: true },
    });
    if (!zone || zone.deletedAt || zone.organizationId !== this.context.organizationId) {
      return `metadata.datacenter "${zoneId}" is not a zone in your organization`;
    }
    return null;
  }
}

function toSummary(row: StackRow): StackSummaryBody {
  const counts = StackDocCountsSchema.safeParse(row.doc);
  const spec = counts.success ? counts.data.spec : undefined;
  return {
    id: row.id,
    name: row.name,
    phase: row.phase,
    paused: row.paused,
    zoneId: row.zoneId,
    image: row.image,
    reconcileIntervalSeconds: row.reconcileIntervalSeconds,
    hostCount: spec?.hosts?.length ?? 0,
    roleCount: Object.keys(spec?.roles ?? {}).length,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt?.toISOString() ?? null,
  };
}

function liveProvisioningStatus(
  persisted: 'requested' | 'ok' | 'failed',
  lifecycle: ServerLifecycleStatus | undefined,
): 'requested' | 'ok' | 'failed' {
  if (lifecycle === ServerLifecycleStatus.PROVISIONED) return 'ok';
  if (lifecycle === ServerLifecycleStatus.FAILED) return 'failed';
  return persisted;
}

interface StackSummaryBody {
  id: string;
  name: string;
  phase: StackRow['phase'];
  paused: boolean;
  zoneId: string | null;
  image: string | null;
  reconcileIntervalSeconds: number | null;
  hostCount: number;
  roleCount: number;
  createdAt: string;
  updatedAt: string | null;
}

interface ProvisioningEntryBody {
  hostId: string;
  serverId: string | null;
  status: 'requested' | 'ok' | 'failed';
  error: string | null;
  requestedAt: string;
  updatedAt: string | null;
}
