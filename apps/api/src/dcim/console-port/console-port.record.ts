import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import { CableTerminationType, ConsolePortType } from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import { CONSOLE_PORT_TABLE } from '@repo/device-domain';
import { deviceRoleSummaryInclude, DeviceRoleSummaryRowSchema } from 'src/common/summary-select';
import { z } from 'zod';
import { deleteUncabledPorts } from '../cable/port-delete';
import { listPortRecords, type PortListQuery } from '../connected-endpoint/port-page.query';
import { assertParentDeviceReachable } from '../parent-device.utils';
import { consolePortPaginationConfig } from './console-port.pagination';

export const ConsolePortPersistenceSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.nativeEnum(ConsolePortType).nullable(),
  speed: z.number().nullable(),
  description: z.string().nullable(),
  deviceId: z.string(),
  device: DeviceRoleSummaryRowSchema.optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export interface CreateConsolePortInput {
  name: string;
  type?: ConsolePortType | null;
  speed?: number | null;
  description?: string | null;
}

export interface UpdateConsolePortInput {
  name?: string;
  type?: ConsolePortType | null;
  speed?: number | null;
  description?: string | null;
}

export class ConsolePortRecord extends createActiveRecord(ConsolePortPersistenceSchema, 'consolePort', {
  tenantField: 'device.supplierId',
  include: deviceRoleSummaryInclude,
  actions: { read: 'dcim:read', create: 'dcim:create', update: 'dcim:update', delete: 'dcim:delete' },
}) {
  static async listPaginated(query: PortListQuery): Promise<PaginatedResult<ConsolePortRecord>> {
    this.requireAction('read');
    return listPortRecords(CONSOLE_PORT_TABLE, query, consolePortPaginationConfig, (ids) =>
      this.findMany({ where: { id: { in: ids } }, include: deviceRoleSummaryInclude }),
    );
  }

  static async findByIdOrThrow(id: string): Promise<ConsolePortRecord> {
    this.requireAction('read');
    const record = await this.findOne({ where: { id }, include: deviceRoleSummaryInclude });
    if (!record) {
      throw new NotFoundException('Console port not found');
    }
    return record;
  }

  static async createForDevice(deviceId: string, input: CreateConsolePortInput): Promise<ConsolePortRecord> {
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
        type: input.type ?? undefined,
        speed: input.speed ?? undefined,
        description: input.description ?? undefined,
      },
      include: deviceRoleSummaryInclude,
    });
    return new this(created, 'persisted');
  }

  static async updateById(id: string, input: UpdateConsolePortInput): Promise<ConsolePortRecord> {
    this.requireAction('update');
    const record = await this.findByIdOrThrow(id);

    if (input.name !== undefined) {
      await this.ensureNameUnique(record.data.deviceId, input.name, id);
    }

    record.set(input);
    await record.save();
    return record;
  }

  static async deleteById(id: string): Promise<void> {
    this.requireAction('delete');
    const record = await this.findByIdOrThrow(id);
    await deleteUncabledPorts(CableTerminationType.CONSOLE_PORT, [id], (tx) => record.delete({ tx }));
  }

  private static async ensureNameUnique(deviceId: string, name: string, excludeId?: string) {
    const delegate = this._unscopedDelegate();
    const existing = await delegate.findFirst({
      where: { deviceId, name, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (existing) {
      throw new ConflictException('Console port name must be unique per device');
    }
  }
}
