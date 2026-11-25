import { NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import type { RoutersQuery, UpdateRouterRequest } from '@repo/api-client';
import { DeviceRole, DeviceStatus, Prisma, RouterPowerStatus, TagObjectType } from '@repo/database';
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

const routerAggregateInclude = {
  router: true,
  ...deviceCoreInclude,
} satisfies Prisma.DeviceInclude;

export const RouterPersistenceSchema = DeviceSpecColumnsSchema.merge(DeviceCoreRowSchema).extend({
  router: z.object({
    id: z.string(),
    routerType: z.string().nullable(),
    bgpAsn: z.coerce.number().int().nullable(),
    powerStatus: z.nativeEnum(RouterPowerStatus).nullable(),
  }),
});

type _RawRouterAggregate = Prisma.DeviceGetPayload<{ include: typeof routerAggregateInclude }>;
export type RouterAggregate = Omit<_RawRouterAggregate, 'router'> & {
  router: Omit<NonNullable<_RawRouterAggregate['router']>, 'bgpAsn'> & { bgpAsn: number | null };
};

export class RouterRecord extends createActiveRecord(RouterPersistenceSchema, 'device', {
  tenantField: 'supplierId',
  extension: { relationName: 'router' },
  discriminator: { role: DeviceRole.Router },
  softDeleteField: 'deletedAt',
  include: routerAggregateInclude,
  actions: { read: 'device:read', create: 'device:create', update: 'device:update', delete: 'device:delete' },
}) {
  get data(): Readonly<RouterAggregate> {
    return super.data as unknown as Readonly<RouterAggregate>;
  }

  static async findByDeviceId(
    deviceId: string,
    opts?: { tx?: Prisma.TransactionClient; includeDeleted?: boolean },
  ): Promise<RouterRecord | null> {
    this.requireAction('read');
    return this.findById(deviceId, opts);
  }

  static async findByDeviceIdOrThrow(
    deviceId: string,
    opts?: { tx?: Prisma.TransactionClient; includeDeleted?: boolean },
  ): Promise<RouterRecord> {
    const record = await this.findByDeviceId(deviceId, opts);
    if (!record) throw new NotFoundException('Router not found');
    return record;
  }

  static async listPaginated(query: RoutersQuery): Promise<PaginatedResult<RouterAggregate>> {
    this.requireAction('read');
    const where: Prisma.DeviceWhereInput = {
      ...deviceListWhere(query),
      ...(await taggedWhereClause(ActiveRecordRegistry.client, TagObjectType.DEVICE, query.tagId)),
      ...(query.decommissioned ? { deletedAt: { not: null } } : {}),
    };

    return paginateQuery<RouterAggregate>(
      this._paginationDelegate<RouterAggregate>({ includeDeleted: query.decommissioned ?? false }),
      query,
      deviceListPaginationConfig,
      { where },
    );
  }

  static async updateByDeviceId(
    deviceId: string,
    input: UpdateRouterRequest,
  ): Promise<DeviceUpdateResult<RouterRecord>> {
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

  private applyPatch(input: UpdateRouterRequest): void {
    const devicePatch = buildDeviceCorePatch(input);

    const routerPatch: {
      routerType?: string | null;
      bgpAsn?: number | null;
      powerStatus?: RouterPowerStatus | null;
    } = {};
    if (input.routerType !== undefined) routerPatch.routerType = input.routerType;
    if (input.bgpAsn !== undefined) routerPatch.bgpAsn = input.bgpAsn;
    if (input.powerStatus !== undefined) routerPatch.powerStatus = input.powerStatus;

    this.set({ ...devicePatch, ...(Object.keys(routerPatch).length > 0 ? { router: routerPatch } : {}) });
  }
}
