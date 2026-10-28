import { Injectable } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import type { PatchPanel, PatchPanelListResponse, PatchPanelsQuery, UpdatePatchPanelRequest } from '@repo/api-client';
import { loadDeviceCoreExtras } from '@repo/device-domain';
import { TagAssignmentRepository } from '@repo/tags';
import { PatchPanelPresenter } from './patch-panel.presenter';
import { PatchPanelRecord } from './patch-panel.record';

@Injectable()
export class PatchPanelService {
  constructor(private readonly tagAssignments: TagAssignmentRepository) {}

  async list(query: PatchPanelsQuery): Promise<PatchPanelListResponse> {
    const result = await PatchPanelRecord.listPaginated(query);
    const extras = await this.extras(result.data.map((row) => row.id));
    return { data: result.data.map((row) => PatchPanelPresenter.toResponse(row, extras(row.id))), meta: result.meta };
  }

  async findByDeviceId(deviceId: string): Promise<PatchPanel> {
    return this.present(PatchPanelRecord.findByDeviceIdOrThrow(deviceId, { includeDeleted: true }), deviceId);
  }

  async update(deviceId: string, body: UpdatePatchPanelRequest): Promise<PatchPanel> {
    return this.present(PatchPanelRecord.updateByDeviceId(deviceId, body), deviceId);
  }

  async decommission(deviceId: string): Promise<void> {
    await PatchPanelRecord.decommissionByDeviceId(deviceId);
  }

  private extras(deviceIds: string[]) {
    return loadDeviceCoreExtras(ActiveRecordRegistry.client, this.tagAssignments, deviceIds);
  }

  private async present(pending: Promise<PatchPanelRecord>, deviceId: string): Promise<PatchPanel> {
    const [record, extras] = await Promise.all([pending, this.extras([deviceId])]);
    return PatchPanelPresenter.toResponse(record.data, extras(deviceId));
  }
}
