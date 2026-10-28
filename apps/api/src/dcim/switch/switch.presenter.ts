import type { Switch } from '@repo/api-client';
import { type DeviceCoreExtras, presentDeviceCore } from '@repo/device-domain';
import type { SwitchAggregate } from './switch.record';

export class SwitchPresenter {
  static toResponse(data: SwitchAggregate, { tags, cables }: DeviceCoreExtras): Switch {
    return {
      deviceId: data.id,
      name: data.name,
      nickname: data.nickname,
      powerStatus: data.switch.powerStatus,
      switchRole: data.switch.switchRole,
      fabric: data.switch.fabric,
      portCount: data.switch.portCount,
      ...presentDeviceCore(data, tags, cables),
      deletedAt: data.deletedAt,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
