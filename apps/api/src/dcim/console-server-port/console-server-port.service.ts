import { Injectable } from '@nestjs/common';
import type { DcimConsoleServerPort } from '@repo/api-client';
import { CONSOLE_SERVER_PORT_TABLE } from '@repo/device-domain';
import { TagAssignmentRepository } from '@repo/tags';
import { PortCascadeService } from '../cable/port-cascade.service';
import { ConnectedEndpointService } from '../connected-endpoint/connected-endpoint.service';
import { PortService } from '../connected-endpoint/port.service';
import { ConsoleServerPortPresenter } from './console-server-port.presenter';
import {
  ConsoleServerPortRecord,
  CreateConsoleServerPortInput,
  UpdateConsoleServerPortInput,
} from './console-server-port.record';

@Injectable()
export class ConsoleServerPortService extends PortService<
  ConsoleServerPortRecord,
  DcimConsoleServerPort,
  CreateConsoleServerPortInput,
  UpdateConsoleServerPortInput
> {
  constructor(
    connectedEndpoints: ConnectedEndpointService,
    cascade: PortCascadeService,
    tagAssignments: TagAssignmentRepository,
  ) {
    super(
      connectedEndpoints,
      cascade,
      CONSOLE_SERVER_PORT_TABLE.terminationType,
      ConsoleServerPortRecord,
      ConsoleServerPortPresenter.toResponse,
      { repository: tagAssignments, objectType: CONSOLE_SERVER_PORT_TABLE.tagObjectType },
    );
  }
}
