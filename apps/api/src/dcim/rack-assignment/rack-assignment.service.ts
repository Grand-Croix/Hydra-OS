import { Injectable } from '@nestjs/common';
import type { DcimRackAssignment, DcimRackAssignmentListQuery, DcimRackAssignmentListResponse } from '@repo/api-client';
import { RackAssignmentPresenter } from './rack-assignment.presenter';
import { AssignDeviceInput, RackAssignmentRecord, UpdateAssignmentInput } from './rack-assignment.record';

@Injectable()
export class RackAssignmentService {
  async list(query: DcimRackAssignmentListQuery): Promise<DcimRackAssignmentListResponse> {
    const result = await RackAssignmentRecord.listPaginated(query);
    return { ...result, data: result.data.map((record) => RackAssignmentPresenter.toResponse(record)) };
  }

  async assign(input: AssignDeviceInput): Promise<DcimRackAssignment> {
    return RackAssignmentPresenter.toResponse(await RackAssignmentRecord.assign(input));
  }

  async update(id: string, input: UpdateAssignmentInput): Promise<DcimRackAssignment> {
    return RackAssignmentPresenter.toResponse(await RackAssignmentRecord.updateById(id, input));
  }

  async unassign(id: string): Promise<void> {
    await RackAssignmentRecord.deleteById(id);
  }
}
