import { NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import type { RackBrushesQuery, UpdateRackBrushRequest } from '@repo/api-client';
import { DeviceRole, DeviceStatus, Prisma, TagObjectType } from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import { paginateQuery } from '@repo/database/pagination';
import {
  deviceCoreInclude,
  DeviceCoreRowSchema,
  deviceListPaginationConfig,
  deviceListWhere,
  DeviceSpecColumnsSchema,
  softDeleteDeviceCables,
} from '@repo/device-domain';
import { taggedWhereClause } from '@repo/tags';
import { buildDeviceCorePatch, type DeviceUpdateResult, saveDeviceCoreUpdate } from 'src/common/device-core-patch.util';
import { z } from 'zod';

const rackBrushAggregateInclude = {
  rackBrush: true,
  ...deviceCoreInclude,
} satisfies Prisma.DeviceInclude;

export const RackBrushPersistenceSchema = DeviceSpecColumnsSchema.merge(DeviceCoreRowSchema).extend({
  rackBrush: z.object({
    id: z.string(),
    brushMaterial: z.string().nullable(),
    rackUnitHeight: z.number().int().nullable(),
  }),
});

type _RawRackBrushAggregate = Prisma.DeviceGetPayload<{ include: typeof rackBrushAggregateInclude }>;
export type RackBrushAggregate = Omit<_RawRackBrushAggregate, 'rackBrush'> & {
  rackBrush: NonNullable<_RawRackBrushAggregate['rackBrush']>;
};

export class RackBrushRecord extends createActiveRecord(RackBrushPersistenceSchema, 'device', {
  tenantField: 'supplierId',
  extension: { relationName: 'rackBrush' },
  discriminator: { role: DeviceRole.RackBrush },
  softDeleteField: 'deletedAt',
  include: rackBrushAggregateInclude,
  actions: { read: 'device:read', create: 'device:create', update: 'device:update', delete: 'device:delete' },
}) {
  get data(): Readonly<RackBrushAggregate> {
    return super.data as unknown as Readonly<RackBrushAggregate>;
  }

  static async findByDeviceId(
    deviceId: string,
    opts?: { tx?: Prisma.TransactionClient; includeDeleted?: boolean },
  ): Promise<RackBrushRecord | null> {
    this.requireAction('read');
    return this.findById(deviceId, opts);
  }

  static async findByDeviceIdOrThrow(
    deviceId: string,
    opts?: { tx?: Prisma.TransactionClient; includeDeleted?: boolean },
  ): Promise<RackBrushRecord> {
    const record = await this.findByDeviceId(deviceId, opts);
    if (!record) throw new NotFoundException('Rack brush not found');
    return record;
  }

  static async listPaginated(query: RackBrushesQuery): Promise<PaginatedResult<RackBrushAggregate>> {
    this.requireAction('read');
    const where: Prisma.DeviceWhereInput = {
      ...deviceListWhere(query),
      ...(await taggedWhereClause(ActiveRecordRegistry.client, TagObjectType.DEVICE, query.tagId)),
      ...(query.decommissioned ? { deletedAt: { not: null } } : {}),
    };

    return paginateQuery<RackBrushAggregate>(
      this._paginationDelegate<RackBrushAggregate>({ includeDeleted: query.decommissioned ?? false }),
      query,
      deviceListPaginationConfig,
      { where },
    );
  }

  static async updateByDeviceId(
    deviceId: string,
    input: UpdateRackBrushRequest,
  ): Promise<DeviceUpdateResult<RackBrushRecord>> {
    this.requireAction('update');
    const record = await this.findByDeviceIdOrThrow(deviceId);
    return saveDeviceCoreUpdate(record, input, () => record.applyPatch(input));
  }

  static async decommissionByDeviceId(deviceId: string): Promise<void> {
    this.requireAction('delete');
    await ActiveRecordRegistry.transaction(async (tx) => {
      const record = await this.findByDeviceIdOrThrow(deviceId, { tx });
      record.set({ deletedAt: new Date(), status: DeviceStatus.MAINTENANCE });
      await record.save({ tx });
      await softDeleteDeviceCables(tx, [deviceId]);
    });
  }

  private applyPatch(input: UpdateRackBrushRequest): void {
    const devicePatch = buildDeviceCorePatch(input);

    const rolePatch: { brushMaterial?: string | null; rackUnitHeight?: number | null } = {};
    if (input.brushMaterial !== undefined) rolePatch.brushMaterial = input.brushMaterial;
    if (input.rackUnitHeight !== undefined) rolePatch.rackUnitHeight = input.rackUnitHeight;

    this.set({ ...devicePatch, ...(Object.keys(rolePatch).length > 0 ? { rackBrush: rolePatch } : {}) });
  }
}
