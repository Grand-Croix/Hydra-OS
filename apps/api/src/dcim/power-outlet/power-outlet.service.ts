import { Injectable } from '@nestjs/common';
import type { DcimPowerOutlet } from '@repo/api-client';
import { POWER_OUTLET_TABLE } from '@repo/device-domain';
import { TagAssignmentRepository } from '@repo/tags';
import { PortCascadeService } from '../cable/port-cascade.service';
import { ConnectedEndpointService } from '../connected-endpoint/connected-endpoint.service';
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
  constructor(
    connectedEndpoints: ConnectedEndpointService,
    cascade: PortCascadeService,
    tagAssignments: TagAssignmentRepository,
  ) {
    super(
      connectedEndpoints,
      cascade,
      POWER_OUTLET_TABLE.terminationType,
      PowerOutletRecord,
      PowerOutletPresenter.toResponse,
      {
        repository: tagAssignments,
        objectType: POWER_OUTLET_TABLE.tagObjectType,
      },
    );
  }
}
