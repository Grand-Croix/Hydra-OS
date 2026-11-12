import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import { CableTerminationType, PortType } from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import { REAR_PORT_TABLE } from '@repo/device-domain';
import { MAPPED_REAR_PORT_DELETE_MESSAGE } from '@repo/utils';
import { DeviceRoleSummaryRowSchema, deviceRoleSummarySelect } from 'src/common/summary-select';
import { z } from 'zod';
import { deleteUncabledPorts } from '../cable/port-delete';
import { listPortRecords, type PortListQuery } from '../connected-endpoint/port-page.query';
import { assertParentDeviceReachable } from '../parent-device.utils';
import { rearPortPaginationConfig } from './rear-port.pagination';

const rearPortInclude = {
  device: { select: deviceRoleSummarySelect },
  frontPorts: { select: { id: true, name: true, rearPortPosition: true }, orderBy: { rearPortPosition: 'asc' } },
} as const;

export const RearPortPersistenceSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.nativeEnum(PortType),
  positions: z.number(),
  description: z.string().nullable(),
  deviceId: z.string(),
  device: DeviceRoleSummaryRowSchema.optional(),
  frontPorts: z.array(z.object({ id: z.string(), name: z.string(), rearPortPosition: z.number() })).optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export interface CreateRearPortInput {
  name: string;
  type: PortType;
  positions?: number;
  description?: string | null;
}

export interface UpdateRearPortInput {
  name?: string;
  type?: PortType;
  positions?: number;
  description?: string | null;
}

export class RearPortRecord extends createActiveRecord(RearPortPersistenceSchema, 'rearPort', {
  tenantField: 'device.supplierId',
  include: rearPortInclude,
  actions: { read: 'dcim:read', create: 'dcim:create', update: 'dcim:update', delete: 'dcim:delete' },
}) {
  static async listPaginated(query: PortListQuery): Promise<PaginatedResult<RearPortRecord>> {
    this.requireAction('read');
    return listPortRecords(REAR_PORT_TABLE, query, rearPortPaginationConfig, (ids) =>
      this.findMany({ where: { id: { in: ids } } }),
    );
  }

  static async findByIdOrThrow(id: string): Promise<RearPortRecord> {
    this.requireAction('read');
    const record = await this.findOne({ where: { id } });
    if (!record) {
      throw new NotFoundException('Rear port not found');
    }
    return record;
  }

  static async createForDevice(deviceId: string, input: CreateRearPortInput): Promise<RearPortRecord> {
    this.requireAction('create');
    const ctx = ActiveRecordRegistry.context;
    if (!ctx) {
      throw new BadRequestException('No active organization in request context');
    }
    await assertParentDeviceReachable(deviceId, ctx.organizationId);
    await this.ensureNameUnique(deviceId, input.name);

    const delegate = this._unscopedDelegate();
    const created = await delegate.create({
      data: {
        deviceId,
        name: input.name,
        type: input.type,
        positions: input.positions ?? 1,
        description: input.description ?? undefined,
      },
      include: rearPortInclude,
    });

    return new this(created, 'persisted');
  }

  static async updateById(id: string, input: UpdateRearPortInput): Promise<RearPortRecord> {
    this.requireAction('update');
    const record = await this.findByIdOrThrow(id);

    if (input.name !== undefined) {
      await this.ensureNameUnique(record.data.deviceId, input.name, id);
    }

    if (input.positions !== undefined) {
      await this.ensurePositionsNotBelowFrontPortCount(id, input.positions);
    }

    record.set(input);
    await record.save();
    return record;
  }

  static async deleteById(id: string): Promise<void> {
    this.requireAction('delete');
    const record = await this.findByIdOrThrow(id);
    await deleteUncabledPorts(CableTerminationType.REAR_PORT, [id], async (tx) => {
      if ((await tx.frontPort.count({ where: { rearPortId: id } })) > 0) {
        throw new ConflictException(MAPPED_REAR_PORT_DELETE_MESSAGE);
      }
      await record.delete({ tx });
    });
  }

  private static async ensureNameUnique(deviceId: string, name: string, excludeId?: string) {
    const delegate = this._unscopedDelegate();
    const existing = await delegate.findFirst({
      where: { deviceId, name, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (existing) {
      throw new ConflictException('Rear port name must be unique per device');
    }
  }

  private static async ensurePositionsNotBelowFrontPortCount(rearPortId: string, newPositions: number) {
    const client = ActiveRecordRegistry.client;
    const count = await client.frontPort.count({ where: { rearPortId } });
    if (newPositions < count) {
      throw new BadRequestException(`Cannot reduce positions below ${count} (${count} front ports are mapped)`);
    }
  }
}
