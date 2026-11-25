import type { PluginCommissioningRequest, PluginCommissioningRequests } from '@hydrahost/plugin-sdk';
import { BadRequestException, Injectable } from '@nestjs/common';
import { commissioningRoutes as routes } from '@repo/api-client';

import { OperatorCommissioningDiagnosticsService } from './commissioning-diagnostics.service';
import { OperatorCommissioningService } from './commissioning.service';

// No authz here by design: plugins gate their own callers (operator-only) — the
// trust boundary is documented on the `PLUGIN_COMMISSIONING_REQUESTS` SDK token.
@Injectable()
export class HostPluginCommissioningRequests implements PluginCommissioningRequests {
  constructor(
    private readonly commissioning: OperatorCommissioningService,
    private readonly diagnostics: OperatorCommissioningDiagnosticsService,
  ) {}

  async request({ operation, params, body, query }: PluginCommissioningRequest): Promise<unknown> {
    switch (operation) {
      case 'scanZoneManagementSubnets': {
        const p = routes.scanZoneManagementSubnets.pathParams.parse(params);
        const b = routes.scanZoneManagementSubnets.body.parse(body);
        return this.commissioning.scanZoneManagementSubnets(p.zoneId, b.subnets);
      }
      case 'listZoneManagementSubnets': {
        const p = routes.listZoneManagementSubnets.pathParams.parse(params);
        return this.commissioning.listManagementSubnets(p.zoneId);
      }
      case 'pollCommissioningScan': {
        const p = routes.pollCommissioningScan.pathParams.parse(params);
        return this.commissioning.pollScanSession(p.zoneId, p.sessionId);
      }
      case 'enrichCommissioningDevice': {
        const p = routes.enrichCommissioningDevice.pathParams.parse(params);
        return this.commissioning.enrichDevice(p.zoneId, routes.enrichCommissioningDevice.body.parse(body));
      }
      case 'pollCommissioningEnrichment': {
        const p = routes.pollCommissioningEnrichment.pathParams.parse(params);
        return this.commissioning.pollEnrichmentStatus(p.zoneId, p.planId);
      }
      case 'cancelCommissioningEnrichment': {
        const p = routes.cancelCommissioningEnrichment.pathParams.parse(params);
        return this.commissioning.cancelEnrichment(p.zoneId, p.planId);
      }
      case 'refreshCommissioningEnrichment': {
        const p = routes.refreshCommissioningEnrichment.pathParams.parse(params);
        const b = routes.refreshCommissioningEnrichment.body.parse(body);
        return { devices: await this.commissioning.refreshEnrichment(p.zoneId, b.devices) };
      }
      case 'validateCommissioning': {
        const p = routes.validateCommissioning.pathParams.parse(params);
        const b = routes.validateCommissioning.body.parse(body);
        return this.commissioning.validateCommissioning(p.zoneId, b.devices);
      }
      case 'commissionDevices': {
        const p = routes.commissionDevices.pathParams.parse(params);
        const b = routes.commissionDevices.body.parse(body);
        return this.commissioning.commissionDevices(p.zoneId, b.devices);
      }
      case 'getCommissioningProgress': {
        const p = routes.getCommissioningProgress.pathParams.parse(params);
        return this.commissioning.getCommissioningProgress(p.zoneId);
      }
      case 'acknowledgeCommissioning': {
        const p = routes.acknowledgeCommissioning.pathParams.parse(params);
        return this.commissioning.acknowledgeCommissioning(p.zoneId, p.deviceId);
      }
      case 'retryCommissioning': {
        const p = routes.retryCommissioning.pathParams.parse(params);
        const b = routes.retryCommissioning.body.parse(body);
        return this.commissioning.retryCommissioning(p.zoneId, p.deviceId, b.device);
      }
      case 'retryCommissioningStep': {
        const p = routes.retryCommissioningStep.pathParams.parse(params);
        return this.commissioning.retryCommissioningStep(p.zoneId, p.deviceId);
      }
      case 'cancelCommissioning': {
        const p = routes.cancelCommissioning.pathParams.parse(params);
        return this.commissioning.cancelCommissioning(p.zoneId, p.deviceId);
      }
      case 'getCommissioningPreflight': {
        const p = routes.getCommissioningPreflight.pathParams.parse(params);
        return this.diagnostics.getPreflight(p.zoneId);
      }
      case 'getCommissioningBootTrail': {
        const p = routes.getCommissioningBootTrail.pathParams.parse(params);
        return this.diagnostics.getBootTrail(p.zoneId, routes.getCommissioningBootTrail.query.parse(query));
      }
      case 'listCommissioningAttempts': {
        const p = routes.listCommissioningAttempts.pathParams.parse(params);
        return this.diagnostics.listAttempts(p.zoneId, routes.listCommissioningAttempts.query.parse(query));
      }
      case 'listCommissioningAttemptEvents': {
        const p = routes.listCommissioningAttemptEvents.pathParams.parse(params);
        return this.diagnostics.listAttemptEvents(p.zoneId, p.jobId);
      }
      case 'getCommissioningAttemptLogs': {
        const p = routes.getCommissioningAttemptLogs.pathParams.parse(params);
        return this.diagnostics.getAttemptLogs(
          p.zoneId,
          p.jobId,
          routes.getCommissioningAttemptLogs.query.parse(query),
        );
      }
      default: {
        const unknownOperation: never = operation;
        throw new BadRequestException(`Unknown commissioning operation ${String(unknownOperation)}`);
      }
    }
  }
}
