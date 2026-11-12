import { Injectable } from '@nestjs/common';
import type { DcimRearPort } from '@repo/api-client';
import { REAR_PORT_TABLE } from '@repo/device-domain';
import { TagAssignmentRepository } from '@repo/tags';
import { PortCascadeService } from '../cable/port-cascade.service';
import { ConnectedEndpointService } from '../connected-endpoint/connected-endpoint.service';
import { PortService } from '../connected-endpoint/port.service';
import { RearPortPresenter } from './rear-port.presenter';
import { CreateRearPortInput, RearPortRecord, UpdateRearPortInput } from './rear-port.record';

@Injectable()
export class RearPortService extends PortService<
  RearPortRecord,
  DcimRearPort,
  CreateRearPortInput,
  UpdateRearPortInput
> {
  constructor(
    connectedEndpoints: ConnectedEndpointService,
    cascade: PortCascadeService,
    tagAssignments: TagAssignmentRepository,
  ) {
    super(connectedEndpoints, cascade, REAR_PORT_TABLE.terminationType, RearPortRecord, RearPortPresenter.toResponse, {
      repository: tagAssignments,
      objectType: REAR_PORT_TABLE.tagObjectType,
    });
  }
}
