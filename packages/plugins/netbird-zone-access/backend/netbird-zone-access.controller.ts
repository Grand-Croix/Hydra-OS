import { PLUGIN_REQUEST_CONTEXT, type PluginRequestContext } from '@hydrahost/plugin-sdk';
import { Controller, Inject } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';

import { contractFragment } from '../contract';

import { BridgeSetupKeyService } from './bridge-setup-key.service';
import { JitGrantService } from './jit-grant.service';
import { TopologyReconcilerService } from './netbird-topology-reconciler.service';

@Controller()
export class NetbirdZoneAccessController {
  constructor(
    private readonly jitGrant: JitGrantService,
    private readonly reconciler: TopologyReconcilerService,
    private readonly bridgeSetupKeys: BridgeSetupKeyService,
    @Inject(PLUGIN_REQUEST_CONTEXT) private readonly ctx: PluginRequestContext,
  ) {}

  @TsRestHandler(contractFragment.netbirdReconcileZone)
  reconcileZone() {
    return tsRestHandler(contractFragment.netbirdReconcileZone, async ({ params }) => {
      this.ctx.requirePermission('zone', 'update');
      return { status: 200, body: await this.reconciler.reconcileZoneForOrg(params.zoneId, this.ctx.organizationId) };
    });
  }

  @TsRestHandler(contractFragment.netbirdListLedger)
  listLedger() {
    return tsRestHandler(contractFragment.netbirdListLedger, async ({ params }) => {
      this.ctx.requirePermission('zone', 'read');
      return { status: 200, body: await this.reconciler.listLedgerForOrg(params.zoneId, this.ctx.organizationId) };
    });
  }

  @TsRestHandler(contractFragment.netbirdMintBridgeSetupKey)
  mintBridgeSetupKey() {
    return tsRestHandler(contractFragment.netbirdMintBridgeSetupKey, async ({ params, body }) => {
      this.ctx.requirePermission('zone', 'update');
      return {
        status: 200,
        body: await this.bridgeSetupKeys.mintForOrg(params.zoneId, this.ctx.organizationId, body.bridgeName),
      };
    });
  }

  @TsRestHandler(contractFragment.netbirdRequestGrant)
  requestGrant() {
    return tsRestHandler(contractFragment.netbirdRequestGrant, async ({ body }) => {
      this.ctx.requirePermission('zone', 'update');
      return {
        status: 200,
        body: await this.jitGrant.requestGrant(
          body.zoneId,
          body.ttlHours,
          { userId: this.ctx.userId, email: this.ctx.email },
          this.ctx.organizationId,
        ),
      };
    });
  }

  @TsRestHandler(contractFragment.netbirdListGrants)
  listGrants() {
    return tsRestHandler(contractFragment.netbirdListGrants, async ({ query }) => {
      this.ctx.requirePermission('zone', 'read');
      return { status: 200, body: await this.jitGrant.listGrants(this.ctx.organizationId, query.zoneId) };
    });
  }
}
