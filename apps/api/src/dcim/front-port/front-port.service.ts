import { Injectable } from '@nestjs/common';
import type { DcimFrontPort } from '@repo/api-client';
import { TagAssignmentRepository } from '@repo/tags';
import { ConnectedEndpointService } from '../connected-endpoint/connected-endpoint.service';
import { FRONT_PORT_TABLE } from '../connected-endpoint/port-page.query';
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
  constructor(connectedEndpoints: ConnectedEndpointService, tagAssignments: TagAssignmentRepository) {
    super(connectedEndpoints, FRONT_PORT_TABLE.terminationType, FrontPortRecord, FrontPortPresenter.toResponse, {
      repository: tagAssignments,
      objectType: FRONT_PORT_TABLE.tagObjectType,
    });
  }
}
