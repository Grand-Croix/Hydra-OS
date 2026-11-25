import type { DeviceModel, DeviceModelDetail, DeviceRoleCount } from '@repo/api-client';
import { nameSummary } from 'src/common/summary-select';
import type { DeviceModelRecord } from './device-model.record';

export class DeviceModelPresenter {
  static toResponse(record: DeviceModelRecord): DeviceModel {
    const data = record.data;
    return {
      id: data.id,
      manufacturer: nameSummary(data.manufacturer),
      model: data.model,
      slug: data.slug,
      formFactor: data.formFactor,
      description: data.description,
      isFullDepth: data.isFullDepth,
      heightU: data.heightU,
      maxPowerW: data.maxPowerW,
      airflow: data.airflow,
      deviceCount: data._count.devices,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }

  static toDetail(record: DeviceModelRecord, devicesByRole: DeviceRoleCount[]): DeviceModelDetail {
    return { ...this.toResponse(record), devicesByRole };
  }
}
