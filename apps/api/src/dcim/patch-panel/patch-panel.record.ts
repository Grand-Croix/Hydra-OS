import { NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import type { PatchPanelsQuery, UpdatePatchPanelRequest } from '@repo/api-client';
import { DeviceRole, DeviceStatus, Prisma, TagObjectType } from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import { paginateQuery } from '@repo/database/pagination';
import {
  countConnectedPatchPortCables,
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

const patchPanelAggregateInclude = {
  patchPanel: true,
  ...deviceCoreInclude,
} satisfies Prisma.DeviceInclude;

export const PatchPanelPersistenceSchema = DeviceSpecColumnsSchema.merge(DeviceCoreRowSchema).extend({
  patchPanel: z.object({
    id: z.string(),
    panelType: z.string().nullable(),
    portCount: z.number().int().nullable(),
    rackUnitHeight: z.number().int().nullable(),
  }),
});

type _RawPatchPanelAggregate = Prisma.DeviceGetPayload<{ include: typeof patchPanelAggregateInclude }>;
export type PatchPanelAggregate = Omit<_RawPatchPanelAggregate, 'patchPanel'> & {
  patchPanel: NonNullable<_RawPatchPanelAggregate['patchPanel']>;
};

export class PatchPanelRecord extends createActiveRecord(PatchPanelPersistenceSchema, 'device', {
  tenantField: 'supplierId',
  extension: { relationName: 'patchPanel' },
  discriminator: { role: DeviceRole.PatchPanel },
  softDeleteField: 'deletedAt',
  include: patchPanelAggregateInclude,
  actions: { read: 'device:read', create: 'device:create', update: 'device:update', delete: 'device:delete' },
}) {
  get data(): Readonly<PatchPanelAggregate> {
    return super.data as unknown as Readonly<PatchPanelAggregate>;
  }

  static async findByDeviceId(
    deviceId: string,
    opts?: { tx?: Prisma.TransactionClient; includeDeleted?: boolean },
  ): Promise<PatchPanelRecord | null> {
    this.requireAction('read');
    return this.findById(deviceId, opts);
  }

  static async findByDeviceIdOrThrow(
    deviceId: string,
    opts?: { tx?: Prisma.TransactionClient; includeDeleted?: boolean },
  ): Promise<PatchPanelRecord> {
    const record = await this.findByDeviceId(deviceId, opts);
    if (!record) throw new NotFoundException('Patch panel not found');
    return record;
  }

  static async listPaginated(query: PatchPanelsQuery): Promise<PaginatedResult<PatchPanelAggregate>> {
    this.requireAction('read');
    const where: Prisma.DeviceWhereInput = {
      ...deviceListWhere(query),
      ...(await taggedWhereClause(ActiveRecordRegistry.client, TagObjectType.DEVICE, query.tagId)),
      ...(query.decommissioned ? { deletedAt: { not: null } } : {}),
    };

    return paginateQuery<PatchPanelAggregate>(
      this._paginationDelegate<PatchPanelAggregate>({ includeDeleted: query.decommissioned ?? false }),
      query,
      deviceListPaginationConfig,
      { where },
    );
  }

  static async updateByDeviceId(
    deviceId: string,
    input: UpdatePatchPanelRequest,
  ): Promise<DeviceUpdateResult<PatchPanelRecord>> {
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
      const connected = await countConnectedPatchPortCables(tx, deviceId);
      if (connected > 0) {
        throw new UnprocessableEntityException(
          `Patch panel has ${connected} connected front/rear port cable(s); disconnect them before decommissioning`,
        );
      }
      await softDeleteDeviceCables(tx, [deviceId]);
    });
  }

  private applyPatch(input: UpdatePatchPanelRequest): void {
    const devicePatch = buildDeviceCorePatch(input);

    const rolePatch: { panelType?: string | null; portCount?: number | null; rackUnitHeight?: number | null } = {};
    if (input.panelType !== undefined) rolePatch.panelType = input.panelType;
    if (input.portCount !== undefined) rolePatch.portCount = input.portCount;
    if (input.rackUnitHeight !== undefined) rolePatch.rackUnitHeight = input.rackUnitHeight;

    this.set({ ...devicePatch, ...(Object.keys(rolePatch).length > 0 ? { patchPanel: rolePatch } : {}) });
  }
}
