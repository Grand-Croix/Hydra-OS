import { NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import type { SwitchesQuery, UpdateSwitchRequest } from '@repo/api-client';
import { DeviceRole, DeviceStatus, Prisma, SwitchPowerStatus, TagObjectType } from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import { paginateQuery } from '@repo/database/pagination';
import {
  deviceCoreInclude,
  DeviceCoreRowSchema,
  deviceListWhere,
  DeviceSpecColumnsSchema,
  softDeleteDeviceCables,
  switchListPaginationConfig,
} from '@repo/device-domain';
import { taggedWhereClause } from '@repo/tags';
import { buildDeviceCorePatch, type DeviceUpdateResult, saveDeviceCoreUpdate } from 'src/common/device-core-patch.util';
import { z } from 'zod';

const switchAggregateInclude = {
  switch: true,
  ...deviceCoreInclude,
} satisfies Prisma.DeviceInclude;

export const SwitchPersistenceSchema = DeviceSpecColumnsSchema.merge(DeviceCoreRowSchema).extend({
  switch: z.object({
    id: z.string(),
    switchRole: z.string().nullable(),
    fabric: z.string().nullable(),
    portCount: z.number().int().nullable(),
    powerStatus: z.nativeEnum(SwitchPowerStatus).nullable(),
  }),
});

type _RawSwitchAggregate = Prisma.DeviceGetPayload<{ include: typeof switchAggregateInclude }>;
export type SwitchAggregate = Omit<_RawSwitchAggregate, 'switch'> & {
  switch: NonNullable<_RawSwitchAggregate['switch']>;
};

export class SwitchRecord extends createActiveRecord(SwitchPersistenceSchema, 'device', {
  tenantField: 'supplierId',
  extension: { relationName: 'switch' },
  discriminator: { role: DeviceRole.Switch },
  softDeleteField: 'deletedAt',
  include: switchAggregateInclude,
  actions: { read: 'device:read', create: 'device:create', update: 'device:update', delete: 'device:delete' },
}) {
  get data(): Readonly<SwitchAggregate> {
    return super.data as unknown as Readonly<SwitchAggregate>;
  }

  static async findByDeviceId(
    deviceId: string,
    opts?: { tx?: Prisma.TransactionClient; includeDeleted?: boolean },
  ): Promise<SwitchRecord | null> {
    this.requireAction('read');
    return this.findById(deviceId, opts);
  }

  static async findByDeviceIdOrThrow(
    deviceId: string,
    opts?: { tx?: Prisma.TransactionClient; includeDeleted?: boolean },
  ): Promise<SwitchRecord> {
    const record = await this.findByDeviceId(deviceId, opts);
    if (!record) throw new NotFoundException('Switch not found');
    return record;
  }

  static async listPaginated(query: SwitchesQuery): Promise<PaginatedResult<SwitchAggregate>> {
    this.requireAction('read');
    const where: Prisma.DeviceWhereInput = {
      ...deviceListWhere(query),
      ...(await taggedWhereClause(ActiveRecordRegistry.client, TagObjectType.DEVICE, query.tagId)),
      ...(query.decommissioned ? { deletedAt: { not: null } } : {}),
      ...(query.switchRole || query.fabric
        ? { switch: { is: { switchRole: query.switchRole, fabric: query.fabric } } }
        : {}),
    };

    return paginateQuery<SwitchAggregate>(
      this._paginationDelegate<SwitchAggregate>({ includeDeleted: query.decommissioned ?? false }),
      query,
      switchListPaginationConfig,
      { where },
    );
  }

  static async updateByDeviceId(
    deviceId: string,
    input: UpdateSwitchRequest,
  ): Promise<DeviceUpdateResult<SwitchRecord>> {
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

  private applyPatch(input: UpdateSwitchRequest): void {
    const devicePatch = buildDeviceCorePatch(input);

    const switchPatch: {
      switchRole?: string | null;
      fabric?: string | null;
      portCount?: number | null;
      powerStatus?: SwitchPowerStatus | null;
    } = {};
    if (input.switchRole !== undefined) switchPatch.switchRole = input.switchRole;
    if (input.fabric !== undefined) switchPatch.fabric = input.fabric;
    if (input.portCount !== undefined) switchPatch.portCount = input.portCount;
    if (input.powerStatus !== undefined) switchPatch.powerStatus = input.powerStatus;

    this.set({ ...devicePatch, ...(Object.keys(switchPatch).length > 0 ? { switch: switchPatch } : {}) });
  }
}
