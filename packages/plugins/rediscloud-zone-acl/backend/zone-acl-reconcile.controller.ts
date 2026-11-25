import { PLUGIN_REQUEST_CONTEXT, type PluginRequestContext } from '@hydrahost/plugin-sdk';
import { PLUGIN_OPERATOR_ADMIN_ORG, PluginOperatorGuard } from '@hydrahost/plugin-sdk/nest';
import { Controller, Inject, UseGuards } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';

import { contractFragment } from '../contract';
import { REDISCLOUD_ACTIONS, REDISCLOUD_RESOURCE } from '../permissions';
import { ZoneAclProvisionerService } from './zone-acl-provisioner.service';
import { ZoneAclReconciler } from './zone-acl-reconciler.service';
import { ZoneAclRunService } from './zone-acl-run.service';

type RedisCloudAction = (typeof REDISCLOUD_ACTIONS)[keyof typeof REDISCLOUD_ACTIONS];

@UseGuards(PluginOperatorGuard)
@Controller()
export class ZoneAclReconcileController {
  constructor(
    private readonly reconciler: ZoneAclReconciler,
    private readonly provisioner: ZoneAclProvisionerService,
    private readonly runService: ZoneAclRunService,
    @Inject(PLUGIN_REQUEST_CONTEXT) private readonly ctx: PluginRequestContext,
    @Inject(PLUGIN_OPERATOR_ADMIN_ORG) private readonly adminOrganizationId: string,
  ) {}

  private authorize(action: RedisCloudAction): void {
    this.ctx.requirePermission(REDISCLOUD_RESOURCE, action);
    this.ctx.requireOperator({ adminOrganizationId: this.adminOrganizationId });
  }

  @TsRestHandler(contractFragment.rediscloudZoneAclReconcile)
  reconcile() {
    return tsRestHandler(contractFragment.rediscloudZoneAclReconcile, async () => {
      this.authorize(REDISCLOUD_ACTIONS.reconcile);
      return {
        status: 200,
        body: await this.reconciler.reconcile(),
      };
    });
  }

  @TsRestHandler(contractFragment.rediscloudZoneAclCredential)
  credential() {
    return tsRestHandler(contractFragment.rediscloudZoneAclCredential, async ({ params }) => {
      this.ctx.requirePermission(REDISCLOUD_RESOURCE, REDISCLOUD_ACTIONS.revealCredential);
      this.ctx.requireInstanceOperator();
      return {
        status: 200,
        body: await this.provisioner.fetchCredential(params.zoneId),
      };
    });
  }

  @TsRestHandler(contractFragment.rediscloudZoneAclStatus)
  status() {
    return tsRestHandler(contractFragment.rediscloudZoneAclStatus, async () => {
      this.authorize(REDISCLOUD_ACTIONS.status);
      return {
        status: 200,
        body: await this.runService.status(),
      };
    });
  }

  @TsRestHandler(contractFragment.rediscloudZoneAclZones)
  zones() {
    return tsRestHandler(contractFragment.rediscloudZoneAclZones, async () => {
      this.authorize(REDISCLOUD_ACTIONS.listZones);
      return {
        status: 200,
        body: await this.runService.listZones(),
      };
    });
  }

  @TsRestHandler(contractFragment.rediscloudZoneAclProvision)
  provision() {
    return tsRestHandler(contractFragment.rediscloudZoneAclProvision, async ({ params }) => {
      this.authorize(REDISCLOUD_ACTIONS.provision);
      return {
        status: 202,
        body: await this.runService.startZone(params.zoneId),
      };
    });
  }

  @TsRestHandler(contractFragment.rediscloudZoneAclCancel)
  cancel() {
    return tsRestHandler(contractFragment.rediscloudZoneAclCancel, async () => {
      this.authorize(REDISCLOUD_ACTIONS.cancel);
      return {
        status: 202,
        body: await this.runService.cancel(),
      };
    });
  }
}
