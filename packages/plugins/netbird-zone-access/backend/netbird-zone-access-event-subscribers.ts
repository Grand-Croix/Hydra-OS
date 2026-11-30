import { type HydraOsEventMap, PLUGIN_EVENT_BUS, type PluginEventBus } from '@hydrahost/plugin-sdk';
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { getErrorMessage } from '@repo/utils';

import './netbird-zone-access-events.types';

import { TopologyReconcilerService } from './netbird-topology-reconciler.service';

const PLUGIN_ID = 'netbird-zone-access';

export interface ZoneReconciler {
  reconcileZone(zoneId: string): Promise<unknown>;
}

@Injectable()
export class NetbirdZoneAccessEventSubscribers implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NetbirdZoneAccessEventSubscribers.name);
  private readonly unsubscribers: Array<() => void> = [];

  constructor(
    @Inject(PLUGIN_EVENT_BUS)
    private readonly eventBus: PluginEventBus,
    @Inject(TopologyReconcilerService)
    private readonly reconciler: ZoneReconciler,
  ) {}

  onModuleInit(): void {
    const opts = { pluginId: PLUGIN_ID };
    this.unsubscribers.push(
      this.eventBus.on('zone.created', (e) => this.handleZoneCreated(e), opts),
      this.eventBus.on('zone.deactivated', (e) => this.handleZoneDeactivated(e), opts),
    );
    this.logger.log('Subscribed to zone lifecycle events');
  }

  onModuleDestroy(): void {
    for (const off of this.unsubscribers) off();
    this.unsubscribers.length = 0;
  }

  private async handleZoneCreated(event: HydraOsEventMap['zone.created']): Promise<void> {
    try {
      await this.reconciler.reconcileZone(event.id);
    } catch (error) {
      this.logger.error(`Failed to reconcile zone ${event.id}: ${getErrorMessage(error)}`);
    }
  }

  private async handleZoneDeactivated(event: HydraOsEventMap['zone.deactivated']): Promise<void> {
    try {
      await this.reconciler.reconcileZone(event.id);
    } catch (error) {
      this.logger.error(`Failed to tear down zone ${event.id}: ${getErrorMessage(error)}`);
    }
  }
}
