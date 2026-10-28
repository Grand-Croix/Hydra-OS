import type { DcimRackAssignment } from '@repo/api-client';
import { deviceRoleSummary, rackSummary } from 'src/common/summary-select';
import type { RackAssignmentRecord } from './rack-assignment.record';

export class RackAssignmentPresenter {
  static toResponse(record: RackAssignmentRecord): DcimRackAssignment {
    const { id, device, rack, position, face, heightU } = record.data;
    return {
      id,
      device: deviceRoleSummary(device),
      deviceModel: device.deviceModel && { id: device.deviceModel.id, model: device.deviceModel.model },
      rack: rackSummary(rack),
      position,
      face,
      heightU,
    };
  }
}
