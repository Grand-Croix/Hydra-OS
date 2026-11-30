import { type HydraOsEventMap, PLUGIN_EVENT_BUS, type PluginEventBus } from '@hydrahost/plugin-sdk';
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import './hydraos-events.types';

import { ZoneAclProvisionerService } from './zone-acl-provisioner.service';

const PLUGIN_ID = 'rediscloud-zone-acl';

@Injectable()
export class ZoneAclEventSubscriber implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ZoneAclEventSubscriber.name);
  private readonly unsub: Array<() => void> = [];

  constructor(
    @Inject(ZoneAclProvisionerService) private readonly provisioner: ZoneAclProvisionerService,
    @Inject(PLUGIN_EVENT_BUS) private readonly bus: PluginEventBus,
  ) {}

  onModuleInit(): void {
    const opts = { pluginId: PLUGIN_ID };
    this.unsub.push(this.bus.on('zone.created', (p) => this.onCreated(p), opts));
    this.unsub.push(this.bus.on('zone.deactivated', (p) => this.onDeactivated(p), opts));
  }

  onModuleDestroy(): void {
    for (const off of this.unsub) off();
    this.unsub.length = 0;
  }

  private async onCreated(payload: HydraOsEventMap['zone.created']): Promise<void> {
    try {
      // Provisions the ACL only: `zone.created` carries no actor to attribute a zone-secret write
      // to (same gap as the cron in zone-acl-run.service.ts) — a manual provision run writes it.
      const existingAcls = await this.provisioner.listExistingZoneAcls();
      await this.provisioner.provisionZone(payload.id, existingAcls.get(payload.id));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`zone.created handler failed for zone ${payload.id}: ${message}`);
    }
  }

  private async onDeactivated(payload: HydraOsEventMap['zone.deactivated']): Promise<void> {
    try {
      await this.provisioner.deactivateZone(payload.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`zone.deactivated handler failed for zone ${payload.id}: ${message}`);
    }
  }
}
