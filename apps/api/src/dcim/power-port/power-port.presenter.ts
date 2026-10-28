import type { Connection, DcimPowerPort, TagSummary } from '@repo/api-client';
import { deviceRoleSummary } from 'src/common/summary-select';
import type { PowerPortRecord } from './power-port.record';

export class PowerPortPresenter {
  static toResponse(record: PowerPortRecord, connection: Connection, tags: TagSummary[]): DcimPowerPort {
    const data = record.data;
    return {
      id: data.id,
      name: data.name,
      type: data.type,
      maximumDraw: data.maximumDraw,
      allocatedDraw: data.allocatedDraw,
      description: data.description,
      deviceId: data.deviceId,
      device: deviceRoleSummary(data.device),
      feedSide: null,
      ...connection,
      tags,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
