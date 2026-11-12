import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import { CableTerminationType, FeedLegPhase, PowerOutletType } from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import { feedSidePillConditions, POWER_OUTLET_TABLE } from '@repo/device-domain';
import type { FeedSide } from '@repo/utils';
import { DeviceRoleSummaryRowSchema } from 'src/common/summary-select';
import { z } from 'zod';
import { deleteUncabledPorts } from '../cable/port-delete';
import { listPortRecords, type PortListQuery } from '../connected-endpoint/port-page.query';
import { assertParentDeviceReachable } from '../parent-device.utils';
import { outletFeedSideIs, outletInclude, OutletInletRowSchema } from '../power-feed';
import { PowerPortRecord } from '../power-port/power-port.record';
import { powerOutletPaginationConfig } from './power-outlet.pagination';

export const PowerOutletPersistenceSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.nativeEnum(PowerOutletType).nullable(),
  feedLegPhase: z.nativeEnum(FeedLegPhase).nullable(),
  description: z.string().nullable(),
  deviceId: z.string(),
  device: DeviceRoleSummaryRowSchema.optional(),
  powerPortId: z.string().nullable(),
  powerPort: OutletInletRowSchema.nullable().optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export interface CreatePowerOutletInput {
  name: string;
  type?: PowerOutletType | null;
  feedLegPhase?: FeedLegPhase | null;
  description?: string | null;
  powerPortId?: string | null;
}

export interface UpdatePowerOutletInput {
  name?: string;
  type?: PowerOutletType | null;
  feedLegPhase?: FeedLegPhase | null;
  description?: string | null;
  powerPortId?: string | null;
}

export class PowerOutletRecord extends createActiveRecord(PowerOutletPersistenceSchema, 'powerOutlet', {
  tenantField: 'device.supplierId',
  include: outletInclude,
  actions: { read: 'dcim:read', create: 'dcim:create', update: 'dcim:update', delete: 'dcim:delete' },
}) {
  static async listPaginated(
    query: PortListQuery & { feedSide?: FeedSide },
  ): Promise<PaginatedResult<PowerOutletRecord>> {
    this.requireAction('read');
    return listPortRecords(
      POWER_OUTLET_TABLE,
      query,
      powerOutletPaginationConfig,
      (ids) => this.findMany({ where: { id: { in: ids } } }),
      (pills) => [
        ...(query.feedSide ? [outletFeedSideIs(query.feedSide)] : []),
        ...feedSidePillConditions(pills, outletFeedSideIs),
      ],
    );
  }

  static async findByIdOrThrow(id: string): Promise<PowerOutletRecord> {
    this.requireAction('read');
    const record = await this.findOne({ where: { id } });
    if (!record) {
      throw new NotFoundException('Power outlet not found');
    }
    return record;
  }

  static async createForDevice(deviceId: string, input: CreatePowerOutletInput): Promise<PowerOutletRecord> {
    this.requireAction('create');
    const ctx = ActiveRecordRegistry.context;
    if (!ctx) {
      throw new BadRequestException('No active organization in request context');
    }
    await assertParentDeviceReachable(deviceId, ctx.organizationId);
    await this.ensureNameUnique(deviceId, input.name);
    await this.ensureInletOnDevice(deviceId, input.powerPortId);

    const delegate = this._unscopedDelegate();
    const created = await delegate.create({
      data: {
        deviceId,
        name: input.name,
        type: input.type ?? undefined,
        feedLegPhase: input.feedLegPhase ?? undefined,
        description: input.description ?? undefined,
        powerPortId: input.powerPortId ?? undefined,
      },
      include: outletInclude,
    });
    return new this(created, 'persisted');
  }

  static async updateById(id: string, input: UpdatePowerOutletInput): Promise<PowerOutletRecord> {
    this.requireAction('update');
    const record = await this.findByIdOrThrow(id);

    if (input.name !== undefined) {
      await this.ensureNameUnique(record.data.deviceId, input.name, id);
    }
    await this.ensureInletOnDevice(record.data.deviceId, input.powerPortId);

    record.set(input);
    await record.save();
    return record;
  }

  static async deleteById(id: string): Promise<void> {
    this.requireAction('delete');
    const record = await this.findByIdOrThrow(id);
    await deleteUncabledPorts(CableTerminationType.POWER_OUTLET, [id], (tx) => record.delete({ tx }));
  }

  /** NetBox `PowerOutlet.clean()`: the feeding power port must sit on the outlet's own device. */
  private static async ensureInletOnDevice(deviceId: string, powerPortId: string | null | undefined) {
    if (!powerPortId) return;
    const inlet = await PowerPortRecord.findByIdOrThrow(powerPortId);
    if (inlet.data.deviceId !== deviceId) {
      throw new BadRequestException('Power port must belong to the same device');
    }
  }

  private static async ensureNameUnique(deviceId: string, name: string, excludeId?: string) {
    const delegate = this._unscopedDelegate();
    const existing = await delegate.findFirst({
      where: { deviceId, name, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (existing) {
      throw new ConflictException('Power outlet name must be unique per device');
    }
  }
}
