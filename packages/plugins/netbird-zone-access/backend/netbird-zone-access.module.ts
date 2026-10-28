import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';

import { BridgeSetupKeyService } from './bridge-setup-key.service';
import { BrokkrStateReader } from './brokkr-state.reader';
import { GrantRepository } from './grant.repository';
import { JitGrantService } from './jit-grant.service';
import { NetbirdApiClient } from './netbird-api.client';
import { LedgerRepository } from './netbird-ledger.repository';
import { TopologyReconcilerService } from './netbird-topology-reconciler.service';
import { NetbirdZoneAccessEventSubscribers } from './netbird-zone-access-event-subscribers';
import { NetbirdZoneAccessController } from './netbird-zone-access.controller';
import { NetworkResourceRepository } from './network-resource.repository';
import { ReconcileCron } from './reconcile.cron';

@Module({
  imports: [HttpModule],
  controllers: [NetbirdZoneAccessController],
  providers: [
    NetbirdApiClient,
    BrokkrStateReader,
    LedgerRepository,
    NetworkResourceRepository,
    GrantRepository,
    TopologyReconcilerService,
    JitGrantService,
    BridgeSetupKeyService,
    ReconcileCron,
    NetbirdZoneAccessEventSubscribers,
  ],
})
export class NetbirdZoneAccessModule {}
