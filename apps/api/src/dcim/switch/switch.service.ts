import { Injectable } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import type { Switch, SwitchListResponse, SwitchesQuery, UpdateSwitchRequest } from '@repo/api-client';
import { loadDeviceCoreExtras } from '@repo/device-domain';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { TagAssignmentRepository } from '@repo/tags';
import { DeviceCoreUpdateEffects } from 'src/device-telemetry/device-core-update-effects.service';
import { SwitchPresenter } from './switch.presenter';
import { SwitchRecord } from './switch.record';

@Injectable()
export class SwitchService {
  constructor(
    private readonly tagAssignments: TagAssignmentRepository,
    private readonly deviceTelemetrySync: DeviceTelemetrySync,
    private readonly deviceCoreEffects: DeviceCoreUpdateEffects,
  ) {}

  async list(query: SwitchesQuery): Promise<SwitchListResponse> {
    const result = await SwitchRecord.listPaginated(query);
    const extras = await this.extras(result.data.map((row) => row.id));
    return { data: result.data.map((row) => SwitchPresenter.toResponse(row, extras(row.id))), meta: result.meta };
  }

  async findByDeviceId(deviceId: string): Promise<Switch> {
    return this.present(SwitchRecord.findByDeviceIdOrThrow(deviceId, { includeDeleted: true }), deviceId);
  }

  async update(deviceId: string, body: UpdateSwitchRequest): Promise<Switch> {
    const { record, change } = await SwitchRecord.updateByDeviceId(deviceId, body);
    this.deviceCoreEffects.applied(change);
    return this.present(record, deviceId);
  }

  async decommission(deviceId: string): Promise<void> {
    await SwitchRecord.decommissionByDeviceId(deviceId);
    this.deviceTelemetrySync.markDirty([deviceId]);
  }

  private extras(deviceIds: string[]) {
    return loadDeviceCoreExtras(ActiveRecordRegistry.client, this.tagAssignments, deviceIds);
  }

  private async present(pending: SwitchRecord | Promise<SwitchRecord>, deviceId: string): Promise<Switch> {
    const [record, extras] = await Promise.all([pending, this.extras([deviceId])]);
    return SwitchPresenter.toResponse(record.data, extras(deviceId));
  }
}
