import { PLUGIN_REQUEST_CONTEXT, type PluginRequestContext } from '@hydrahost/plugin-sdk';
import { PLUGIN_OPERATOR_ADMIN_ORG, PluginOperatorGuard } from '@hydrahost/plugin-sdk/nest';
import { Controller, Inject, UseGuards } from '@nestjs/common';
import { TsRestHandler, tsRestHandler } from '@ts-rest/nest';

import { contractFragment } from '../contract';

import { ZctrlSetupKeyService } from './bridge-setup-key.service';
import { HydraOsStateReader } from './hydraos-state.reader';
import { JitGrantService } from './jit-grant.service';
import { TopologyReconcilerService } from './netbird-topology-reconciler.service';
import { ReconcileAllRunner } from './reconcile-all.runner';

type NetbirdAction = 'read' | 'reconcile' | 'mint-setup-key' | 'request-grant';

@UseGuards(PluginOperatorGuard)
@Controller()
export class NetbirdZoneAccessController {
  constructor(
    @Inject(JitGrantService) private readonly jitGrant: Pick<JitGrantService, 'requestGrant' | 'listGrants'>,
    @Inject(TopologyReconcilerService)
    private readonly reconciler: Pick<TopologyReconcilerService, 'reconcileZone' | 'planZone' | 'listLedger'>,
    @Inject(ZctrlSetupKeyService) private readonly zctrlSetupKeys: Pick<ZctrlSetupKeyService, 'mint'>,
    @Inject(ReconcileAllRunner) private readonly reconcileAllRunner: Pick<ReconcileAllRunner, 'reconcileAllRequested'>,
    @Inject(HydraOsStateReader) private readonly state: Pick<HydraOsStateReader, 'listManagedZones'>,
    @Inject(PLUGIN_REQUEST_CONTEXT) private readonly ctx: PluginRequestContext,
    @Inject(PLUGIN_OPERATOR_ADMIN_ORG) private readonly adminOrganizationId: string,
  ) {}

  private authorize(action: NetbirdAction): void {
    this.ctx.requirePermission('netbird', action);
    this.ctx.requireOperator({ adminOrganizationId: this.adminOrganizationId });
  }

  @TsRestHandler(contractFragment.netbirdListZones)
  listZones() {
    return tsRestHandler(contractFragment.netbirdListZones, async () => {
      this.authorize('read');
      return { status: 200, body: await this.state.listManagedZones() };
    });
  }

  @TsRestHandler(contractFragment.netbirdReconcileAllZones)
  reconcileAllZones() {
    return tsRestHandler(contractFragment.netbirdReconcileAllZones, async () => {
      this.authorize('reconcile');
      return { status: 200, body: await this.reconcileAllRunner.reconcileAllRequested() };
    });
  }

  @TsRestHandler(contractFragment.netbirdReconcileZone)
  reconcileZone() {
    return tsRestHandler(contractFragment.netbirdReconcileZone, async ({ params }) => {
      this.authorize('reconcile');
      return { status: 200, body: await this.reconciler.reconcileZone(params.zoneId) };
    });
  }

  @TsRestHandler(contractFragment.netbirdPlanZone)
  planZone() {
    return tsRestHandler(contractFragment.netbirdPlanZone, async ({ params }) => {
      this.authorize('read');
      return { status: 200, body: await this.reconciler.planZone(params.zoneId) };
    });
  }

  @TsRestHandler(contractFragment.netbirdListLedger)
  listLedger() {
    return tsRestHandler(contractFragment.netbirdListLedger, async ({ params }) => {
      this.authorize('read');
      return { status: 200, body: await this.reconciler.listLedger(params.zoneId) };
    });
  }

  @TsRestHandler(contractFragment.netbirdMintBridgeSetupKey)
  mintZctrlSetupKey() {
    return tsRestHandler(contractFragment.netbirdMintBridgeSetupKey, async ({ params, body }) => {
      this.authorize('mint-setup-key');
      return { status: 200, body: await this.zctrlSetupKeys.mint(params.zoneId, body) };
    });
  }

  @TsRestHandler(contractFragment.netbirdRequestGrant)
  requestGrant() {
    return tsRestHandler(contractFragment.netbirdRequestGrant, async ({ body }) => {
      this.authorize('request-grant');
      return {
        status: 200,
        body: await this.jitGrant.requestGrant(body.zoneId, body.ttlHours, {
          userId: this.ctx.userId,
          email: this.ctx.email,
        }),
      };
    });
  }

  @TsRestHandler(contractFragment.netbirdListGrants)
  listGrants() {
    return tsRestHandler(contractFragment.netbirdListGrants, async ({ query }) => {
      this.authorize('read');
      return { status: 200, body: await this.jitGrant.listGrants(query.zoneId) };
    });
  }
}
