import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import { CableTerminationType, PowerPortType, Prisma } from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import { feedSidePillConditions, POWER_PORT_TABLE } from '@repo/device-domain';
import type { FeedSide } from '@repo/utils';
import { deviceRoleSummaryInclude, DeviceRoleSummaryRowSchema } from 'src/common/summary-select';
import { z } from 'zod';
import { deleteUncabledPorts } from '../cable/port-delete';
import { listPortRecords, type PortListQuery } from '../connected-endpoint/port-page.query';
import { assertParentDeviceReachable } from '../parent-device.utils';
import { powerPortFeedSide, powerPortFeedSideIs } from '../power-feed';
import { powerPortPaginationConfig } from './power-port.pagination';

export const PowerPortPersistenceSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.nativeEnum(PowerPortType).nullable(),
  maximumDraw: z.number().nullable(),
  allocatedDraw: z.number().nullable(),
  description: z.string().nullable(),
  deviceId: z.string(),
  device: DeviceRoleSummaryRowSchema.optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

const FeedSideRowsSchema = z.array(z.object({ id: z.string(), feedSide: z.enum(['A', 'B']).nullable() }));

export interface CreatePowerPortInput {
  name: string;
  type?: PowerPortType | null;
  maximumDraw?: number | null;
  allocatedDraw?: number | null;
  description?: string | null;
}

export interface UpdatePowerPortInput {
  name?: string;
  type?: PowerPortType | null;
  maximumDraw?: number | null;
  allocatedDraw?: number | null;
  description?: string | null;
}

export class PowerPortRecord extends createActiveRecord(PowerPortPersistenceSchema, 'powerPort', {
  tenantField: 'device.supplierId',
  include: deviceRoleSummaryInclude,
  actions: { read: 'dcim:read', create: 'dcim:create', update: 'dcim:update', delete: 'dcim:delete' },
}) {
  static async listPaginated(
    query: PortListQuery & { feedSide?: FeedSide },
  ): Promise<PaginatedResult<PowerPortRecord>> {
    this.requireAction('read');
    return listPortRecords(
      POWER_PORT_TABLE,
      query,
      powerPortPaginationConfig,
      (ids) => this.findMany({ where: { id: { in: ids } } }),
      (pills) => [
        ...(query.feedSide ? [powerPortFeedSideIs(query.feedSide)] : []),
        ...feedSidePillConditions(pills, powerPortFeedSideIs),
      ],
    );
  }

  /** Each port's feed side, inherited across its cable when its own label names none. */
  static async feedSides(ids: string[]): Promise<Map<string, FeedSide | null>> {
    this.requireAction('read');
    const ctx = ActiveRecordRegistry.context;
    if (!ctx) {
      throw new BadRequestException('No active organization in request context');
    }
    if (ids.length === 0) return new Map();
    const rows = FeedSideRowsSchema.parse(
      await ActiveRecordRegistry.client.$queryRaw(Prisma.sql`
        SELECT p."id", ${powerPortFeedSide} AS "feedSide"
        FROM "PowerPort" p JOIN "Device" d ON d."id" = p."deviceId"
        WHERE d."supplierId" = ${ctx.organizationId} AND p."id" IN (${Prisma.join(ids)})`),
    );
    return new Map(rows.map((row) => [row.id, row.feedSide]));
  }

  static async findByIdOrThrow(id: string): Promise<PowerPortRecord> {
    this.requireAction('read');
    const record = await this.findOne({ where: { id } });
    if (!record) {
      throw new NotFoundException('Power port not found');
    }
    return record;
  }

  static async createForDevice(deviceId: string, input: CreatePowerPortInput): Promise<PowerPortRecord> {
    this.requireAction('create');
    const ctx = ActiveRecordRegistry.context;
    if (!ctx) {
      throw new BadRequestException('No active organization in request context');
    }
    await assertParentDeviceReachable(deviceId, ctx.organizationId);
    await this.ensureNameUnique(deviceId, input.name);
    this.validateDraw(input.maximumDraw, input.allocatedDraw);

    const delegate = this._unscopedDelegate();
    const created = await delegate.create({
      data: {
        deviceId,
        name: input.name,
        type: input.type ?? undefined,
        maximumDraw: input.maximumDraw ?? undefined,
        allocatedDraw: input.allocatedDraw ?? undefined,
        description: input.description ?? undefined,
      },
      include: deviceRoleSummaryInclude,
    });
    return new this(created, 'persisted');
  }

  static async updateById(id: string, input: UpdatePowerPortInput): Promise<PowerPortRecord> {
    this.requireAction('update');
    const record = await this.findByIdOrThrow(id);

    if (input.name !== undefined) {
      await this.ensureNameUnique(record.data.deviceId, input.name, id);
    }

    record.set(input);
    this.validateDraw(record.data.maximumDraw, record.data.allocatedDraw);

    await record.save();
    return record;
  }

  static async deleteById(id: string): Promise<void> {
    this.requireAction('delete');
    const record = await this.findByIdOrThrow(id);
    await deleteUncabledPorts(CableTerminationType.POWER_PORT, [id], (tx) => record.delete({ tx }));
  }

  private static validateDraw(maximumDraw?: number | null, allocatedDraw?: number | null) {
    if (maximumDraw != null && allocatedDraw != null && allocatedDraw > maximumDraw) {
      throw new BadRequestException('Allocated draw cannot exceed maximum draw');
    }
  }

  private static async ensureNameUnique(deviceId: string, name: string, excludeId?: string) {
    const delegate = this._unscopedDelegate();
    const existing = await delegate.findFirst({
      where: { deviceId, name, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (existing) {
      throw new ConflictException('Power port name must be unique per device');
    }
  }
}
