import { randomUUID } from 'node:crypto';

import { PLUGIN_EVENT_BUS, type BrokkrEventMap, type PluginEventBus } from '@hydrahost/plugin-sdk';
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { hubEventSource, type HydraConnectEvent } from '@repo/hydra-connect-client';
import { getErrorMessage } from '@repo/utils';

import type { HydraConnectConfig } from '../schemas';
import { HYDRA_CONNECT_CONFIG } from './config.token';
import { ConnectClient } from './connect.client';
import { InstanceRepository, type InstanceStore } from './instance.repository';
import { USAGE_EVENT_NAMES, usageProperties, type UsageEvent, type UsageProperties } from './usage-events';

const PLUGIN_ID = 'hydra-connect';

export function toHydraConnectEvent(
  event: UsageEvent,
  data: UsageProperties,
  instanceId: string,
  now: Date,
  id: string = randomUUID(),
): HydraConnectEvent {
  return {
    specversion: '1.0',
    id,
    source: hubEventSource(instanceId),
    // The bus event name as is: source already says which hub sent it.
    type: event,
    time: now.toISOString(),
    datacontenttype: 'application/json',
    data,
  };
}

/** Sends each hub bus event to Hydra Connect as its hand-picked usage properties, one per request, as it fires. */
@Injectable()
export class UsageEventSender implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(UsageEventSender.name);
  private readonly unsubscribers: Array<() => void> = [];

  constructor(
    @Inject(PLUGIN_EVENT_BUS) private readonly eventBus: PluginEventBus,
    private readonly client: ConnectClient,
    @Inject(InstanceRepository) private readonly instances: InstanceStore,
    @Inject(HYDRA_CONNECT_CONFIG) private readonly config: HydraConnectConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.enabled) return;
    for (const event of USAGE_EVENT_NAMES) {
      this.unsubscribers.push(this.eventBus.on(event, (payload) => this.send(event, payload), { pluginId: PLUGIN_ID }));
    }
  }

  onApplicationShutdown(): void {
    for (const off of this.unsubscribers) off();
    this.unsubscribers.length = 0;
  }

  // No outbox and no retry: an event Hydra Connect refuses or never receives is dropped and logged.
  async send<E extends UsageEvent>(event: E, payload: BrokkrEventMap[E], now = new Date()): Promise<void> {
    try {
      const instance = await this.instances.find();
      if (!instance) return;
      const body = {
        events: [toHydraConnectEvent(event, usageProperties(event, payload, now), instance.instanceId, now)],
      };
      const reply = await this.client.post('/events', body, instance.apiKey);
      if (reply.status !== 200) {
        this.logger.warn(`Hydra Connect dropped ${event}: HTTP ${reply.status}`);
        return;
      }
      await this.instances.recordEventsSent();
    } catch (error) {
      this.logger.warn(`Hydra Connect did not get ${event}: ${getErrorMessage(error)}`);
    }
  }
}
