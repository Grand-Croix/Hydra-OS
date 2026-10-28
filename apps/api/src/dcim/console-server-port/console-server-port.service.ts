import { Injectable } from '@nestjs/common';
import type { DcimConsoleServerPort } from '@repo/api-client';
import { TagAssignmentRepository } from '@repo/tags';
import { ConnectedEndpointService } from '../connected-endpoint/connected-endpoint.service';
import { CONSOLE_SERVER_PORT_TABLE } from '../connected-endpoint/port-page.query';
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
  constructor(connectedEndpoints: ConnectedEndpointService, tagAssignments: TagAssignmentRepository) {
    super(
      connectedEndpoints,
      CONSOLE_SERVER_PORT_TABLE.terminationType,
      ConsoleServerPortRecord,
      ConsoleServerPortPresenter.toResponse,
      { repository: tagAssignments, objectType: CONSOLE_SERVER_PORT_TABLE.tagObjectType },
    );
  }
}
