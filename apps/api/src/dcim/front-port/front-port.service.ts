import { Injectable } from '@nestjs/common';
import type { DcimFrontPort } from '@repo/api-client';
import { FRONT_PORT_TABLE } from '@repo/device-domain';
import { TagAssignmentRepository } from '@repo/tags';
import { PortCascadeService } from '../cable/port-cascade.service';
import { ConnectedEndpointService } from '../connected-endpoint/connected-endpoint.service';
import { PortService } from '../connected-endpoint/port.service';
import { FrontPortPresenter } from './front-port.presenter';
import { CreateFrontPortInput, FrontPortRecord, UpdateFrontPortInput } from './front-port.record';

@Injectable()
export class FrontPortService extends PortService<
  FrontPortRecord,
  DcimFrontPort,
  CreateFrontPortInput,
  UpdateFrontPortInput
> {
  constructor(
    connectedEndpoints: ConnectedEndpointService,
    cascade: PortCascadeService,
    tagAssignments: TagAssignmentRepository,
  ) {
    super(
      connectedEndpoints,
      cascade,
      FRONT_PORT_TABLE.terminationType,
      FrontPortRecord,
      FrontPortPresenter.toResponse,
      {
        repository: tagAssignments,
        objectType: FRONT_PORT_TABLE.tagObjectType,
      },
    );
  }
}
