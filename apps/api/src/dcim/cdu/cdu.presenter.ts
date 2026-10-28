import type { Cdu } from '@repo/api-client';
import { type DeviceCoreExtras, presentDeviceCore } from '@repo/device-domain';
import type { CduAggregate } from './cdu.record';

export class CduPresenter {
  static toResponse(data: CduAggregate, { tags, cables }: DeviceCoreExtras): Cdu {
    return {
      deviceId: data.id,
      name: data.name,
      nickname: data.nickname,
      powerStatus: data.cdu.powerStatus,
      coolantType: data.cdu.coolantType,
      ratedFlowRateLpm: data.cdu.ratedFlowRateLpm,
      ratedThermalCapacityKw: data.cdu.ratedThermalCapacityKw,
      airflow: data.cdu.airflow,
      ...presentDeviceCore(data, tags, cables),
      deletedAt: data.deletedAt,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
