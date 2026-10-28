import type { Connection, DcimFrontPort, TagSummary } from '@repo/api-client';
import { deviceRoleSummary } from 'src/common/summary-select';
import type { FrontPortRecord } from './front-port.record';

export class FrontPortPresenter {
  static toResponse(record: FrontPortRecord, connection: Connection, tags: TagSummary[]): DcimFrontPort {
    const data = record.data;
    return {
      id: data.id,
      name: data.name,
      type: data.type,
      rearPortPosition: data.rearPortPosition,
      description: data.description,
      deviceId: data.deviceId,
      device: deviceRoleSummary(data.device),
      rearPortId: data.rearPortId,
      rearPort: { id: data.rearPort.id, name: data.rearPort.name, positions: data.rearPort.positions },
      ...connection,
      tags,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
