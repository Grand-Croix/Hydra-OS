import { Injectable } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import type { RackBrush, RackBrushListResponse, RackBrushesQuery, UpdateRackBrushRequest } from '@repo/api-client';
import { loadDeviceCoreExtras } from '@repo/device-domain';
import { TagAssignmentRepository } from '@repo/tags';
import { DeviceCoreUpdateEffects } from 'src/device-telemetry/device-core-update-effects.service';
import { RackBrushPresenter } from './rack-brush.presenter';
import { RackBrushRecord } from './rack-brush.record';

@Injectable()
export class RackBrushService {
  constructor(
    private readonly tagAssignments: TagAssignmentRepository,
    private readonly deviceCoreEffects: DeviceCoreUpdateEffects,
  ) {}

  async list(query: RackBrushesQuery): Promise<RackBrushListResponse> {
    const result = await RackBrushRecord.listPaginated(query);
    const extras = await this.extras(result.data.map((row) => row.id));
    return { data: result.data.map((row) => RackBrushPresenter.toResponse(row, extras(row.id))), meta: result.meta };
  }

  async findByDeviceId(deviceId: string): Promise<RackBrush> {
    return this.present(RackBrushRecord.findByDeviceIdOrThrow(deviceId, { includeDeleted: true }), deviceId);
  }

  async update(deviceId: string, body: UpdateRackBrushRequest): Promise<RackBrush> {
    const { record, change } = await RackBrushRecord.updateByDeviceId(deviceId, body);
    this.deviceCoreEffects.applied(change);
    return this.present(record, deviceId);
  }

  async decommission(deviceId: string): Promise<void> {
    await RackBrushRecord.decommissionByDeviceId(deviceId);
  }

  private extras(deviceIds: string[]) {
    return loadDeviceCoreExtras(ActiveRecordRegistry.client, this.tagAssignments, deviceIds);
  }

  private async present(pending: RackBrushRecord | Promise<RackBrushRecord>, deviceId: string): Promise<RackBrush> {
    const [record, extras] = await Promise.all([pending, this.extras([deviceId])]);
    return RackBrushPresenter.toResponse(record.data, extras(deviceId));
  }
}
