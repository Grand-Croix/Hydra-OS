import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import { CableTerminationType, ConsolePortType } from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import { CONSOLE_SERVER_PORT_TABLE } from '@repo/device-domain';
import { deviceRoleSummaryInclude, DeviceRoleSummaryRowSchema } from 'src/common/summary-select';
import { z } from 'zod';
import { deleteUncabledPorts } from '../cable/port-delete';
import { listPortRecords, type PortListQuery } from '../connected-endpoint/port-page.query';
import { assertParentDeviceReachable } from '../parent-device.utils';
import { consoleServerPortPaginationConfig } from './console-server-port.pagination';

export const ConsoleServerPortPersistenceSchema = z.object({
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

export interface CreateConsoleServerPortInput {
  name: string;
  type?: ConsolePortType | null;
  speed?: number | null;
  description?: string | null;
}

export interface UpdateConsoleServerPortInput {
  name?: string;
  type?: ConsolePortType | null;
  speed?: number | null;
  description?: string | null;
}

export class ConsoleServerPortRecord extends createActiveRecord(
  ConsoleServerPortPersistenceSchema,
  'consoleServerPort',
  {
    tenantField: 'device.supplierId',
    include: deviceRoleSummaryInclude,
    actions: { read: 'dcim:read', create: 'dcim:create', update: 'dcim:update', delete: 'dcim:delete' },
  },
) {
  static async listPaginated(query: PortListQuery): Promise<PaginatedResult<ConsoleServerPortRecord>> {
    this.requireAction('read');
    return listPortRecords(CONSOLE_SERVER_PORT_TABLE, query, consoleServerPortPaginationConfig, (ids) =>
      this.findMany({ where: { id: { in: ids } } }),
    );
  }

  static async findByIdOrThrow(id: string): Promise<ConsoleServerPortRecord> {
    this.requireAction('read');
    const record = await this.findOne({ where: { id } });
    if (!record) {
      throw new NotFoundException('Console server port not found');
    }
    return record;
  }

  static async createForDevice(
    deviceId: string,
    input: CreateConsoleServerPortInput,
  ): Promise<ConsoleServerPortRecord> {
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

  static async updateById(id: string, input: UpdateConsoleServerPortInput): Promise<ConsoleServerPortRecord> {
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
    await deleteUncabledPorts(CableTerminationType.CONSOLE_SERVER_PORT, [id], (tx) => record.delete({ tx }));
  }

  private static async ensureNameUnique(deviceId: string, name: string, excludeId?: string) {
    const delegate = this._unscopedDelegate();
    const existing = await delegate.findFirst({
      where: { deviceId, name, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (existing) {
      throw new ConflictException('Console server port name must be unique per device');
    }
  }
}
