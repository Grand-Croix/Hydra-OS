import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import type { ConnectionListQuery, DcimCableListQuery } from '@repo/api-client';
import {
  CableLengthUnit,
  CableSide,
  CableStatus,
  CableTerminationType,
  CableType,
  Prisma,
  TagObjectType,
} from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import {
  CABLE_TERMINATION_COMPATIBILITY,
  CABLE_WRITE_RETRY_MESSAGE,
  cableEndsLive,
  findHeldCableEnd,
  findPortRows,
  groupIdsByType,
  hasProviderNetworkCircuitSide,
  listCablePage,
  listConnectionPage,
  lockLiveCable,
  portOwnership,
  traceCable,
  withCableEndLocks,
  type CableTrace,
  type ConnectionKind,
  type TracePortRef,
} from '@repo/device-domain';
import { deleteObjectTagAssignments, taggedObjectIds } from '@repo/tags';
import { z } from 'zod';

const CablePersistenceSchema = z.object({
  id: z.string(),
  type: z.nativeEnum(CableType).nullable(),
  status: z.nativeEnum(CableStatus),
  label: z.string().nullable(),
  color: z.string().nullable(),
  length: z.unknown().nullable(),
  lengthUnit: z.nativeEnum(CableLengthUnit).nullable(),
  description: z.string().nullable(),
  cableDetails: z.string().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export interface CableTerminationInput {
  cableSide: CableSide;
  terminationType: CableTerminationType;
  terminationId: string;
}

export interface CreateCableInput {
  type?: CableType | null;
  status?: CableStatus;
  label?: string | null;
  color?: string | null;
  length?: Prisma.Decimal | number | null;
  lengthUnit?: CableLengthUnit | null;
  description?: string | null;
  cableDetails?: string | null;
  terminations: CableTerminationInput[];
}

export interface UpdateCableInput {
  type?: CableType | null;
  status?: CableStatus;
  label?: string | null;
  color?: string | null;
  length?: Prisma.Decimal | number | null;
  lengthUnit?: CableLengthUnit | null;
  description?: string | null;
  cableDetails?: string | null;
}

// Cable tenancy derives from terminations (a supplier owns a cable iff every termination's port sits on its devices); `supplierId` undefined = admin scope — the caller must be admin-protected.
export class CableRecord extends createActiveRecord(CablePersistenceSchema, 'cable', {
  actions: { read: 'dcim:read', create: 'dcim:create', update: 'dcim:update', delete: 'dcim:delete' },
}) {
  static listPaginated(query: DcimCableListQuery, supplierId?: string): Promise<PaginatedResult<CableRecord>> {
    this.requireAction('read');
    const tagged = query.tagId?.length ? taggedObjectIds(TagObjectType.CABLE, query.tagId) : undefined;
    return listCablePage(ActiveRecordRegistry.client, supplierId ?? null, query, (row) => this.fromRow(row), tagged);
  }

  static listConnections(
    kind: ConnectionKind,
    query: ConnectionListQuery,
    supplierId?: string,
  ): Promise<PaginatedResult<CableRecord>> {
    this.requireAction('read');
    return listConnectionPage(ActiveRecordRegistry.client, supplierId ?? null, kind, query, (row) => this.fromRow(row));
  }

  static async trace(start: TracePortRef, supplierId?: string): Promise<CableTrace> {
    this.requireAction('read');
    const trace = await traceCable(ActiveRecordRegistry.client, supplierId ?? null, start);
    if (!trace) throw new NotFoundException('Port not found');
    return trace;
  }

  static async findByIdOrThrow(id: string, supplierId?: string): Promise<CableRecord> {
    this.requireAction('read');
    const record = await this.findOne({ where: { id, deletedAt: null } });
    if (!record) {
      throw new NotFoundException('Cable not found');
    }
    if (supplierId) {
      const terminations = await this.loadTerminations(id);
      const ok = await this.cableOwnedBy(terminations, supplierId);
      if (!ok) {
        // 404 (not 403) so we don't disclose which IDs map to foreign cables.
        throw new NotFoundException('Cable not found');
      }
    }
    return record;
  }

  static async createWithTerminations(input: CreateCableInput, supplierId?: string): Promise<CableRecord> {
    this.requireAction('create');
    this.validateLengthUnit(input.length, input.lengthUnit);
    this.validateTerminations(input.terminations);

    if (supplierId) {
      const ok = await this.terminationsOwnedBy(input.terminations, supplierId);
      if (!ok) {
        throw new ForbiddenException('One or more terminations reference ports outside your organization');
      }
    }

    const created = await this.writeUnderEndLocks(input.terminations, async (tx) => {
      await this.assertTerminationsLive(tx, input.terminations);
      await this.assertTerminationsCableable(tx, input.terminations);
      await this.assertTerminationsFree(tx, input.terminations);
      return this._delegate(tx).create({
        data: {
          type: input.type ?? undefined,
          status: input.status ?? CableStatus.CONNECTED,
          label: input.label ?? undefined,
          color: input.color ?? undefined,
          length: input.length ?? undefined,
          lengthUnit: input.lengthUnit ?? undefined,
          description: input.description ?? undefined,
          cableDetails: input.cableDetails ?? undefined,
          terminations: {
            create: input.terminations.map((t) => ({
              cableSide: t.cableSide,
              terminationType: t.terminationType,
              terminationId: t.terminationId,
            })),
          },
        },
      });
    });

    return new this(created, 'persisted');
  }

  private static writeUnderEndLocks<T>(
    ends: CableTerminationInput[],
    write: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return withCableEndLocks(
      ActiveRecordRegistry.client,
      ends,
      write,
      () => new ConflictException(CABLE_WRITE_RETRY_MESSAGE),
    );
  }

  // Ownership is checked before the locks, so a port that reaches here and is dead went away meanwhile.
  private static async assertTerminationsLive(
    tx: Prisma.TransactionClient,
    terminations: CableTerminationInput[],
  ): Promise<void> {
    if (!(await cableEndsLive(tx, terminations))) {
      throw new NotFoundException('One or more termination ports were not found');
    }
  }

  private static async assertTerminationsCableable(
    tx: Prisma.TransactionClient,
    terminations: CableTerminationInput[],
  ): Promise<void> {
    if (await hasProviderNetworkCircuitSide(tx, terminations)) {
      throw new BadRequestException('Circuit terminations attached to a provider network may not be cabled');
    }
  }

  // A port hosts at most one live cable end; the caller holds the end locks.
  private static async assertTerminationsFree(
    tx: Prisma.TransactionClient,
    terminations: CableTerminationInput[],
  ): Promise<void> {
    const occupied = await findHeldCableEnd(tx, terminations);
    if (occupied) {
      throw new ConflictException(
        `Port ${occupied.terminationType}:${occupied.terminationId} is already connected to another cable`,
      );
    }
  }

  static async updateById(id: string, input: UpdateCableInput, supplierId?: string): Promise<CableRecord> {
    this.requireAction('update');
    const existing = await this.findByIdOrThrow(id, supplierId);

    const effectiveLength = input.length !== undefined ? input.length : existing.data.length;
    const effectiveLengthUnit = input.lengthUnit !== undefined ? input.lengthUnit : existing.data.lengthUnit;
    this.validateLengthUnit(effectiveLength, effectiveLengthUnit);

    const delegate = this._delegate();
    const updated = await delegate.update({
      where: { id },
      data: input,
    });

    return new this(updated, 'persisted');
  }

  /** Lands an empty side on a port; the port must be free and compatible with the other end. */
  static async setTermination(
    id: string,
    side: CableSide,
    termination: Omit<CableTerminationInput, 'cableSide'>,
    supplierId?: string,
  ): Promise<void> {
    this.requireAction('update');
    await this.findByIdOrThrow(id, supplierId);
    const input = { cableSide: side, ...termination };
    try {
      await this.writeUnderEndLocks([input], async (tx) => {
        if (!(await lockLiveCable(tx, id))) throw new NotFoundException('Cable not found');
        const existing = await tx.cableTermination.findMany({
          where: { cableId: id },
          select: { cableSide: true, terminationType: true, terminationId: true },
        });
        if (existing.some((end) => end.cableSide === side)) {
          throw new ConflictException(`Side ${side} of this cable is already connected`);
        }
        const other = existing[0];
        if (other) this.validateTerminations([input, other]);
        if (supplierId && !(await this.terminationsOwnedBy([input], supplierId))) {
          throw new ForbiddenException('The termination references a port outside your organization');
        }
        await this.assertTerminationsLive(tx, [input]);
        await this.assertTerminationsCableable(tx, [input]);
        await this.assertTerminationsFree(tx, [input]);
        await tx.cableTermination.create({ data: { cableId: id, ...input } });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('The port or cable side is already connected');
      }
      throw error;
    }
  }

  static async deleteById(id: string, supplierId?: string): Promise<void> {
    this.requireAction('delete');
    const record = await this.findByIdOrThrow(id, supplierId);
    await ActiveRecordRegistry.client.$transaction(async (tx) => {
      await deleteObjectTagAssignments(tx, TagObjectType.CABLE, id);
      await record.delete({ tx });
    });
  }

  private static async loadTerminations(
    cableId: string,
  ): Promise<Array<{ terminationType: CableTerminationType; terminationId: string }>> {
    const client = ActiveRecordRegistry.client;
    return client.cableTermination.findMany({
      where: { cableId, cable: { deletedAt: null } },
      select: { terminationType: true, terminationId: true },
    });
  }

  private static async terminationsOwnedBy(
    terminations: Array<{ terminationType: CableTerminationType; terminationId: string }>,
    supplierId: string,
  ): Promise<boolean> {
    if (terminations.length === 0) {
      // Empty cable → unowned, fail closed.
      return false;
    }
    const client = ActiveRecordRegistry.client;

    const checks = [...groupIdsByType(terminations)].map(async ([terminationType, ids]) => {
      const owned = await findPortRows(client, terminationType, ids, { supplierId });
      return { count: owned.length, expected: ids.length };
    });

    const results = await Promise.all(checks);
    return results.every((r) => r.count === r.expected);
  }

  // An end whose port was deleted before ports refused that belongs to nobody, so the cable stays its live ends' owner's.
  private static async cableOwnedBy(
    terminations: Array<{ terminationType: CableTerminationType; terminationId: string }>,
    supplierId: string,
  ): Promise<boolean> {
    const { owned, foreign } = await portOwnership(ActiveRecordRegistry.client, terminations, supplierId);
    return owned.size > 0 && foreign.size === 0;
  }

  static validateLengthUnit(length?: unknown, lengthUnit?: CableLengthUnit | string | null) {
    if (length != null && !lengthUnit) {
      throw new BadRequestException('Length unit is required when length is set');
    }
  }

  static validateTerminations(terminations: CableTerminationInput[]) {
    const aSide = terminations.filter((t) => t.cableSide === CableSide.A);
    const bSide = terminations.filter((t) => t.cableSide === CableSide.B);

    if (aSide.length !== 1 || bSide.length !== 1) {
      throw new BadRequestException('Cable must have exactly one A-side and one B-side termination');
    }

    const a = aSide[0];
    const b = bSide[0];

    if (a.terminationType === b.terminationType && a.terminationId === b.terminationId) {
      throw new BadRequestException('Cannot connect an object to itself');
    }

    const compatibleTypes = CABLE_TERMINATION_COMPATIBILITY[a.terminationType];
    if (!compatibleTypes.includes(b.terminationType)) {
      throw new BadRequestException(
        `Incompatible termination types: ${a.terminationType} cannot connect to ${b.terminationType}`,
      );
    }
  }
}
