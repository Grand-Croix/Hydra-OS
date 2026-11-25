import { NotFoundException } from '@nestjs/common';
import { createActiveRecord } from '@repo/active-record';
import type { UpdateZoneControllerRequest } from '@repo/api-client';
import { DeviceRole } from '@repo/database';
import { DeviceCoreRowSchema, DeviceSpecColumnsSchema } from '@repo/device-domain';
import { buildDeviceCorePatch, type DeviceUpdateResult, saveDeviceCoreUpdate } from 'src/common/device-core-patch.util';

const ZctrlPersistenceSchema = DeviceSpecColumnsSchema.pick({
  id: true,
  supplierId: true,
  role: true,
  name: true,
  nickname: true,
  systemSerial: true,
  chassisSerial: true,
  assetTag: true,
  status: true,
  deviceModelId: true,
  zoneId: true,
  deletedAt: true,
}).merge(DeviceCoreRowSchema.pick({ description: true }));

export class ZctrlRecord extends createActiveRecord(ZctrlPersistenceSchema, 'device', {
  tenantField: 'supplierId',
  discriminator: { role: DeviceRole.Bridge },
  softDeleteField: 'deletedAt',
  actions: { read: 'device:read', update: 'device:update' },
}) {
  // Unannotated like findById: this schema's zod type reads all-optional under the api's non-strict null checks.
  static async findByDeviceIdOrThrow(deviceId: string) {
    this.requireAction('read');
    const record = await this.findById(deviceId);
    if (!record) throw new NotFoundException('Zone controller not found');
    return record;
  }

  static async updateByDeviceId(
    deviceId: string,
    input: UpdateZoneControllerRequest,
  ): Promise<DeviceUpdateResult<ZctrlRecord>> {
    this.requireAction('update');
    const record = await this.findByDeviceIdOrThrow(deviceId);
    return saveDeviceCoreUpdate(record, input, () => record.set(buildDeviceCorePatch(input)));
  }
}
