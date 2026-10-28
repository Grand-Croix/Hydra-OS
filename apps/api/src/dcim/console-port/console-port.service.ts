import { Injectable } from '@nestjs/common';
import type { DcimConsolePort } from '@repo/api-client';
import { TagAssignmentRepository } from '@repo/tags';
import { ConnectedEndpointService } from '../connected-endpoint/connected-endpoint.service';
import { CONSOLE_PORT_TABLE } from '../connected-endpoint/port-page.query';
import { PortService } from '../connected-endpoint/port.service';
import { ConsolePortPresenter } from './console-port.presenter';
import { ConsolePortRecord, CreateConsolePortInput, UpdateConsolePortInput } from './console-port.record';

@Injectable()
export class ConsolePortService extends PortService<
  ConsolePortRecord,
  DcimConsolePort,
  CreateConsolePortInput,
  UpdateConsolePortInput
> {
  constructor(connectedEndpoints: ConnectedEndpointService, tagAssignments: TagAssignmentRepository) {
    super(connectedEndpoints, CONSOLE_PORT_TABLE.terminationType, ConsolePortRecord, ConsolePortPresenter.toResponse, {
      repository: tagAssignments,
      objectType: CONSOLE_PORT_TABLE.tagObjectType,
    });
  }
}
