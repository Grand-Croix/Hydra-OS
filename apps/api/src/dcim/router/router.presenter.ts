import type { Router } from '@repo/api-client';
import { type DeviceCoreExtras, presentDeviceCore } from '@repo/device-domain';
import type { RouterAggregate } from './router.record';

export class RouterPresenter {
  static toResponse(data: RouterAggregate, { tags, cables }: DeviceCoreExtras): Router {
    return {
      deviceId: data.id,
      name: data.name,
      nickname: data.nickname,
      powerStatus: data.router.powerStatus,
      routerType: data.router.routerType,
      bgpAsn: data.router.bgpAsn,
      ...presentDeviceCore(data, tags, cables),
      deletedAt: data.deletedAt,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
