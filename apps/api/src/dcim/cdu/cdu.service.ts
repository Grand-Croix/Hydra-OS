import { Injectable } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import type { Cdu, CduListResponse, CdusQuery, UpdateCduRequest } from '@repo/api-client';
import { loadDeviceCoreExtras } from '@repo/device-domain';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { TagAssignmentRepository } from '@repo/tags';
import { DeviceCoreUpdateEffects } from 'src/device-telemetry/device-core-update-effects.service';
import { CduPresenter } from './cdu.presenter';
import { CduRecord } from './cdu.record';

@Injectable()
export class CduService {
  constructor(
    private readonly tagAssignments: TagAssignmentRepository,
    private readonly deviceTelemetrySync: DeviceTelemetrySync,
    private readonly deviceCoreEffects: DeviceCoreUpdateEffects,
  ) {}

  async list(query: CdusQuery): Promise<CduListResponse> {
    const result = await CduRecord.listPaginated(query);
    const extras = await this.extras(result.data.map((row) => row.id));
    return { data: result.data.map((row) => CduPresenter.toResponse(row, extras(row.id))), meta: result.meta };
  }

  async findByDeviceId(deviceId: string): Promise<Cdu> {
    return this.present(CduRecord.findByDeviceIdOrThrow(deviceId, { includeDeleted: true }), deviceId);
  }

  async update(deviceId: string, body: UpdateCduRequest): Promise<Cdu> {
    const { record, change } = await CduRecord.updateByDeviceId(deviceId, body);
    this.deviceCoreEffects.applied(change);
    return this.present(record, deviceId);
  }

  async decommission(deviceId: string): Promise<void> {
    await CduRecord.decommissionByDeviceId(deviceId);
    this.deviceTelemetrySync.markDirty([deviceId]);
  }

  private extras(deviceIds: string[]) {
    return loadDeviceCoreExtras(ActiveRecordRegistry.client, this.tagAssignments, deviceIds);
  }

  private async present(pending: CduRecord | Promise<CduRecord>, deviceId: string): Promise<Cdu> {
    const [record, extras] = await Promise.all([pending, this.extras([deviceId])]);
    return CduPresenter.toResponse(record.data, extras(deviceId));
  }
}
