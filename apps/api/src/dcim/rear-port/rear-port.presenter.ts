import type { Connection, DcimRearPort, TagSummary } from '@repo/api-client';
import { deviceRoleSummary } from 'src/common/summary-select';
import type { RearPortRecord } from './rear-port.record';

export class RearPortPresenter {
  static toResponse(record: RearPortRecord, connection: Connection, tags: TagSummary[]): DcimRearPort {
    const data = record.data;
    return {
      id: data.id,
      name: data.name,
      type: data.type,
      positions: data.positions,
      description: data.description,
      deviceId: data.deviceId,
      device: deviceRoleSummary(data.device),
      frontPorts: (data.frontPorts ?? []).map((port) => ({
        id: port.id,
        name: port.name,
        rearPortPosition: port.rearPortPosition,
      })),
      ...connection,
      tags,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
