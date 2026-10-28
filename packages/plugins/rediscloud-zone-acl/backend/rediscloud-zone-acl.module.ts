import { Module } from '@nestjs/common';

import { RedisCloudApiClient } from './rediscloud-api-client';
import { ZoneAclEventSubscriber } from './zone-acl-event-subscriber';
import { ZoneAclLedgerRepository } from './zone-acl-ledger.repository';
import { ZoneAclProvisionerService } from './zone-acl-provisioner.service';
import { ZoneAclReconcileController } from './zone-acl-reconcile.controller';
import { ZoneAclReconciler } from './zone-acl-reconciler.service';

@Module({
  controllers: [ZoneAclReconcileController],
  providers: [
    RedisCloudApiClient,
    ZoneAclLedgerRepository,
    ZoneAclProvisionerService,
    ZoneAclEventSubscriber,
    ZoneAclReconciler,
  ],
})
export class RedisCloudZoneAclModule {}
