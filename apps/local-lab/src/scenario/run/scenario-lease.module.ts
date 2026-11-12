import { Global, Module } from '@nestjs/common';

import { OP_LEASE_GATE } from '../../runner/op-lease-gate';
import { ScenarioLeaseService } from './scenario-lease.service';

// global so the stack, fleet and services modules check the lease without importing the scenario module
@Global()
@Module({
  providers: [ScenarioLeaseService, { provide: OP_LEASE_GATE, useExisting: ScenarioLeaseService }],
  exports: [ScenarioLeaseService, OP_LEASE_GATE],
})
export class ScenarioLeaseModule {}
