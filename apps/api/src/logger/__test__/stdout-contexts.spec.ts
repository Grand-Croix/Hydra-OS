// Pins the stdout context a renamed hub class emits. The @Logger(prefix) decorator turns the class
// name into the NestJS ConsoleLogger context, and cross-app tooling (apps/local-sim's lifecycle
// recorder) greps that bracket on hub-api stdout, so a rename here is a consumer-visible break.
import { prefixesForLoggers } from 'src/common/decorators/logger.decorator';
import { ZctrlPresenceReconcilerService } from 'src/dcim-zctrls/zctrl-presence-reconciler.service';
import { ZctrlsService } from 'src/dcim-zctrls/zctrls.service';
import { ZctrlAlertingService } from 'src/heartbeat-monitor/zctrl-alerting.service';
import { ZctrlCommissioningService } from 'src/zctrl/lifecycle/commissioning.service';
import { ZctrlDeprovisionService } from 'src/zctrl/lifecycle/deprovision.service';
import { ZctrlEnrichmentService } from 'src/zctrl/lifecycle/enrichment.service';
import { ZctrlInventoryCollectionService } from 'src/zctrl/lifecycle/inventory-collection.service';
import { ZctrlNetworkScanService } from 'src/zctrl/lifecycle/network-scan.service';
import { ZctrlPowerControlService } from 'src/zctrl/lifecycle/power-control.service';
import { ZctrlProvisionService } from 'src/zctrl/lifecycle/provision.service';
import { ZctrlQueueService } from 'src/zctrl/queue/zctrl-queue.service';
import { ZctrlResultsConsumer } from 'src/zctrl/queue/zctrl-results.consumer';
import { describe, expect, it } from 'vitest';

describe('hub stdout log contexts', () => {
  it('prints the class name as the logger context for the renamed queue classes', () => {
    expect(prefixesForLoggers).toContain(ZctrlResultsConsumer.name);
    expect(prefixesForLoggers).toContain(ZctrlQueueService.name);
  });

  it('prints the class name as the logger context for the renamed lifecycle services', () => {
    expect(prefixesForLoggers).toContain(ZctrlProvisionService.name);
    expect(prefixesForLoggers).toContain(ZctrlCommissioningService.name);
    expect(prefixesForLoggers).toContain(ZctrlDeprovisionService.name);
    expect(prefixesForLoggers).toContain(ZctrlEnrichmentService.name);
    expect(prefixesForLoggers).toContain(ZctrlInventoryCollectionService.name);
    expect(prefixesForLoggers).toContain(ZctrlNetworkScanService.name);
    expect(prefixesForLoggers).toContain(ZctrlPowerControlService.name);
  });

  it('prints the class name as the logger context for the renamed presence services', () => {
    expect(prefixesForLoggers).toContain(ZctrlAlertingService.name);
    expect(prefixesForLoggers).toContain(ZctrlsService.name);
    expect(prefixesForLoggers).toContain(ZctrlPresenceReconcilerService.name);
  });
});
