import { Controller, UseGuards } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';

import { contractFragment } from '../contract';
import { InstanceOperatorGuard } from './operator.guard';
import { ZoneAclProvisionerService } from './zone-acl-provisioner.service';
import { ZoneAclReconciler } from './zone-acl-reconciler.service';

@UseGuards(InstanceOperatorGuard)
@Controller()
export class ZoneAclReconcileController {
  constructor(
    private readonly reconciler: ZoneAclReconciler,
    private readonly provisioner: ZoneAclProvisionerService,
  ) {}

  @TsRestHandler(contractFragment.rediscloudZoneAclReconcile)
  reconcile() {
    return tsRestHandler(contractFragment.rediscloudZoneAclReconcile, async () => ({
      status: 200,
      body: await this.reconciler.reconcile(),
    }));
  }

  @TsRestHandler(contractFragment.rediscloudZoneAclCredential)
  credential() {
    return tsRestHandler(contractFragment.rediscloudZoneAclCredential, async ({ params }) => ({
      status: 200,
      body: await this.provisioner.fetchCredential(params.zoneId),
    }));
  }
}
