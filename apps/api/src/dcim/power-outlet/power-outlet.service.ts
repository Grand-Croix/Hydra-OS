import { Injectable } from '@nestjs/common';
import type { DcimPowerOutlet } from '@repo/api-client';
import { TagAssignmentRepository } from '@repo/tags';
import { ConnectedEndpointService } from '../connected-endpoint/connected-endpoint.service';
import { POWER_OUTLET_TABLE } from '../connected-endpoint/port-page.query';
import { PortService } from '../connected-endpoint/port.service';
import { PowerOutletPresenter } from './power-outlet.presenter';
import { CreatePowerOutletInput, PowerOutletRecord, UpdatePowerOutletInput } from './power-outlet.record';

@Injectable()
export class PowerOutletService extends PortService<
  PowerOutletRecord,
  DcimPowerOutlet,
  CreatePowerOutletInput,
  UpdatePowerOutletInput
> {
  constructor(connectedEndpoints: ConnectedEndpointService, tagAssignments: TagAssignmentRepository) {
    super(connectedEndpoints, POWER_OUTLET_TABLE.terminationType, PowerOutletRecord, PowerOutletPresenter.toResponse, {
      repository: tagAssignments,
      objectType: POWER_OUTLET_TABLE.tagObjectType,
    });
  }
}
