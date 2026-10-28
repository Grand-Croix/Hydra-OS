import type { PatchPanel } from '@repo/api-client';
import { type DeviceCoreExtras, presentDeviceCore } from '@repo/device-domain';
import type { PatchPanelAggregate } from './patch-panel.record';

export class PatchPanelPresenter {
  static toResponse(data: PatchPanelAggregate, { tags, cables }: DeviceCoreExtras): PatchPanel {
    return {
      deviceId: data.id,
      name: data.name,
      nickname: data.nickname,
      panelType: data.patchPanel.panelType,
      portCount: data.patchPanel.portCount,
      rackUnitHeight: data.patchPanel.rackUnitHeight,
      ...presentDeviceCore(data, tags, cables),
      deletedAt: data.deletedAt,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
