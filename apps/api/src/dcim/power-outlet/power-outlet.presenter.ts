import type { Connection, DcimPowerOutlet, TagSummary } from '@repo/api-client';
import { feedSideFromText } from '@repo/utils';
import { deviceRoleSummary } from 'src/common/summary-select';
import { outletFeedSide } from '../power-feed';
import type { PowerOutletRecord } from './power-outlet.record';

export class PowerOutletPresenter {
  static toResponse(record: PowerOutletRecord, connection: Connection, tags: TagSummary[]): DcimPowerOutlet {
    const data = record.data;
    const inlet = data.powerPort;
    return {
      id: data.id,
      name: data.name,
      type: data.type,
      feedLegPhase: data.feedLegPhase,
      description: data.description,
      deviceId: data.deviceId,
      device: deviceRoleSummary(data.device),
      powerPort: inlet && { id: inlet.id, name: inlet.name, feedSide: feedSideFromText(inlet.description) },
      feedSide: outletFeedSide(data.description, inlet),
      ...connection,
      tags,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
