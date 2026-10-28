import type { Connection, DcimConsoleServerPort, TagSummary } from '@repo/api-client';
import { deviceRoleSummary } from 'src/common/summary-select';
import type { ConsoleServerPortRecord } from './console-server-port.record';

export class ConsoleServerPortPresenter {
  static toResponse(
    record: ConsoleServerPortRecord,
    connection: Connection,
    tags: TagSummary[],
  ): DcimConsoleServerPort {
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
