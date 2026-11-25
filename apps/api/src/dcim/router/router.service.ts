import { Injectable } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import type { Router, RouterListResponse, RoutersQuery, UpdateRouterRequest } from '@repo/api-client';
import { loadDeviceCoreExtras } from '@repo/device-domain';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { TagAssignmentRepository } from '@repo/tags';
import { DeviceCoreUpdateEffects } from 'src/device-telemetry/device-core-update-effects.service';
import { RouterPresenter } from './router.presenter';
import { RouterRecord } from './router.record';

@Injectable()
export class RouterService {
  constructor(
    private readonly tagAssignments: TagAssignmentRepository,
    private readonly deviceTelemetrySync: DeviceTelemetrySync,
    private readonly deviceCoreEffects: DeviceCoreUpdateEffects,
  ) {}

  async list(query: RoutersQuery): Promise<RouterListResponse> {
    const result = await RouterRecord.listPaginated(query);
    const extras = await this.extras(result.data.map((row) => row.id));
    return { data: result.data.map((row) => RouterPresenter.toResponse(row, extras(row.id))), meta: result.meta };
  }

  async findByDeviceId(deviceId: string): Promise<Router> {
    return this.present(RouterRecord.findByDeviceIdOrThrow(deviceId, { includeDeleted: true }), deviceId);
  }

  async update(deviceId: string, body: UpdateRouterRequest): Promise<Router> {
    const { record, change } = await RouterRecord.updateByDeviceId(deviceId, body);
    this.deviceCoreEffects.applied(change);
    return this.present(record, deviceId);
  }

  async decommission(deviceId: string): Promise<void> {
    await RouterRecord.decommissionByDeviceId(deviceId);
    this.deviceTelemetrySync.markDirty([deviceId]);
  }

  private extras(deviceIds: string[]) {
    return loadDeviceCoreExtras(ActiveRecordRegistry.client, this.tagAssignments, deviceIds);
  }

  private async present(pending: RouterRecord | Promise<RouterRecord>, deviceId: string): Promise<Router> {
    const [record, extras] = await Promise.all([pending, this.extras([deviceId])]);
    return RouterPresenter.toResponse(record.data, extras(deviceId));
  }
}
