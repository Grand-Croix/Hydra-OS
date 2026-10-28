import type { RackBrush } from '@repo/api-client';
import { type DeviceCoreExtras, presentDeviceCore } from '@repo/device-domain';
import type { RackBrushAggregate } from './rack-brush.record';

export class RackBrushPresenter {
  static toResponse(data: RackBrushAggregate, { tags, cables }: DeviceCoreExtras): RackBrush {
    return {
      deviceId: data.id,
      name: data.name,
      nickname: data.nickname,
      brushMaterial: data.rackBrush.brushMaterial,
      rackUnitHeight: data.rackBrush.rackUnitHeight,
      ...presentDeviceCore(data, tags, cables),
      deletedAt: data.deletedAt,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
