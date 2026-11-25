import { Controller } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';

import { contractFragment } from '../contract';
import { StatusService } from './status.service';

@Controller()
export class StatusController {
  constructor(private readonly statuses: StatusService) {}

  @TsRestHandler(contractFragment.hydraConnectGetStatus)
  status() {
    return tsRestHandler(contractFragment.hydraConnectGetStatus, async () => ({
      status: 200,
      body: await this.statuses.status(),
    }));
  }

  @TsRestHandler(contractFragment.hydraConnectDismissUsageNotice)
  dismissUsageNotice() {
    return tsRestHandler(contractFragment.hydraConnectDismissUsageNotice, async () => ({
      status: 200,
      body: await this.statuses.dismissUsageNotice(),
    }));
  }
}
