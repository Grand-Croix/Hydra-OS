import type { Connection, DcimConsolePort, TagSummary } from '@repo/api-client';
import { deviceRoleSummary } from 'src/common/summary-select';
import type { ConsolePortRecord } from './console-port.record';

export class ConsolePortPresenter {
  static toResponse(record: ConsolePortRecord, connection: Connection, tags: TagSummary[]): DcimConsolePort {
    const data = record.data;
    return {
      id: data.id,
      name: data.name,
      type: data.type,
      speed: data.speed,
      description: data.description,
      deviceId: data.deviceId,
      device: deviceRoleSummary(data.device),
      ...connection,
      tags,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
