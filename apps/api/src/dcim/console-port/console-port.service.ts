import { Injectable } from '@nestjs/common';
import type { DcimConsolePort } from '@repo/api-client';
import { CONSOLE_PORT_TABLE } from '@repo/device-domain';
import { TagAssignmentRepository } from '@repo/tags';
import { PortCascadeService } from '../cable/port-cascade.service';
import { ConnectedEndpointService } from '../connected-endpoint/connected-endpoint.service';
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
  constructor(
    connectedEndpoints: ConnectedEndpointService,
    cascade: PortCascadeService,
    tagAssignments: TagAssignmentRepository,
  ) {
    super(
      connectedEndpoints,
      cascade,
      CONSOLE_PORT_TABLE.terminationType,
      ConsolePortRecord,
      ConsolePortPresenter.toResponse,
      {
        repository: tagAssignments,
        objectType: CONSOLE_PORT_TABLE.tagObjectType,
      },
    );
  }
}
