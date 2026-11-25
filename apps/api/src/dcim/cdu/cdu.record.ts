import { NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import type { CdusQuery, UpdateCduRequest } from '@repo/api-client';
import { Airflow, CduPowerStatus, DeviceRole, DeviceStatus, Prisma, TagObjectType } from '@repo/database';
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

const cduAggregateInclude = {
  cdu: true,
  ...deviceCoreInclude,
} satisfies Prisma.DeviceInclude;

export const CduPersistenceSchema = DeviceSpecColumnsSchema.merge(DeviceCoreRowSchema).extend({
  cdu: z.object({
    id: z.string(),
    coolantType: z.string().nullable(),
    ratedFlowRateLpm: z.number().nullable(),
    ratedThermalCapacityKw: z.number().int().nullable(),
    airflow: z.nativeEnum(Airflow),
    powerStatus: z.nativeEnum(CduPowerStatus).nullable(),
  }),
});

type _RawCduAggregate = Prisma.DeviceGetPayload<{ include: typeof cduAggregateInclude }>;
export type CduAggregate = Omit<_RawCduAggregate, 'cdu'> & { cdu: NonNullable<_RawCduAggregate['cdu']> };

export class CduRecord extends createActiveRecord(CduPersistenceSchema, 'device', {
  tenantField: 'supplierId',
  extension: { relationName: 'cdu' },
  discriminator: { role: DeviceRole.CDU },
  softDeleteField: 'deletedAt',
  include: cduAggregateInclude,
  actions: { read: 'device:read', create: 'device:create', update: 'device:update', delete: 'device:delete' },
}) {
  get data(): Readonly<CduAggregate> {
    return super.data as unknown as Readonly<CduAggregate>;
  }

  static async findByDeviceId(
    deviceId: string,
    opts?: { tx?: Prisma.TransactionClient; includeDeleted?: boolean },
  ): Promise<CduRecord | null> {
    this.requireAction('read');
    return this.findById(deviceId, opts);
  }

  static async findByDeviceIdOrThrow(
    deviceId: string,
    opts?: { tx?: Prisma.TransactionClient; includeDeleted?: boolean },
  ): Promise<CduRecord> {
    const record = await this.findByDeviceId(deviceId, opts);
    if (!record) throw new NotFoundException('CDU not found');
    return record;
  }

  static async listPaginated(query: CdusQuery): Promise<PaginatedResult<CduAggregate>> {
    this.requireAction('read');
    const where: Prisma.DeviceWhereInput = {
      ...deviceListWhere(query),
      ...(await taggedWhereClause(ActiveRecordRegistry.client, TagObjectType.DEVICE, query.tagId)),
      ...(query.decommissioned ? { deletedAt: { not: null } } : {}),
    };

    return paginateQuery<CduAggregate>(
      this._paginationDelegate<CduAggregate>({ includeDeleted: query.decommissioned ?? false }),
      query,
      deviceListPaginationConfig,
      { where },
    );
  }

  static async updateByDeviceId(deviceId: string, input: UpdateCduRequest): Promise<DeviceUpdateResult<CduRecord>> {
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

  private applyPatch(input: UpdateCduRequest): void {
    const devicePatch = buildDeviceCorePatch(input);

    const cduPatch: {
      coolantType?: string | null;
      ratedFlowRateLpm?: number | null;
      ratedThermalCapacityKw?: number | null;
      airflow?: Airflow;
      powerStatus?: CduPowerStatus | null;
    } = {};
    if (input.coolantType !== undefined) cduPatch.coolantType = input.coolantType;
    if (input.ratedFlowRateLpm !== undefined) cduPatch.ratedFlowRateLpm = input.ratedFlowRateLpm;
    if (input.ratedThermalCapacityKw !== undefined) cduPatch.ratedThermalCapacityKw = input.ratedThermalCapacityKw;
    if (input.airflow !== undefined) cduPatch.airflow = input.airflow;
    if (input.powerStatus !== undefined) cduPatch.powerStatus = input.powerStatus;

    this.set({ ...devicePatch, ...(Object.keys(cduPatch).length > 0 ? { cdu: cduPatch } : {}) });
  }
}
