import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';

import { sleep } from '../../common/async/abortable';
import { getErrorMessage } from '../../common/error-utils';
import type { TelegrafManagerPublisherConfig } from '../monitoring.config';

import type { OwnedDevice } from './owned-device.types';
import type { TelegrafConfigWriterLogger } from './telegraf-config-writer.types';

const APP_CLASS_NAME = 'telegraf-manager-publisher';

export interface OwnedDevicesProvider {
  listOwned(): Promise<OwnedDevice[]>;
}

// Ships this bridge's owned-device set to the co-located telegraf-manager (per-device PUT/DELETE on
// change plus a periodic full snapshot). Inert when managerUrl is null; the manager owns rendering.
@Injectable()
export class TelegrafManagerPublisherService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly shutdownController = new AbortController();
  private running = false;
  private tickCount = 0;
  private forceSnapshot = true;
  private hasSeenDevices = false;
  private lastPushed = new Map<string, string>();

  constructor(
    private readonly resolver: OwnedDevicesProvider,
    private readonly config: TelegrafManagerPublisherConfig,
    private readonly logger: TelegrafConfigWriterLogger,
    private readonly jobId: string = '',
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.managerUrl === null) {
      void this.logger.info('telegraf-manager push disabled (TELEGRAF_MANAGER_URL unset)', {
        appClassName: APP_CLASS_NAME,
        jobId: this.jobId,
      });
      return;
    }
    void this.run().catch((error) =>
      this.logger.warning(`publisher loop crashed: ${getErrorMessage(error)}`, {
        appClassName: APP_CLASS_NAME,
        jobId: this.jobId,
      }),
    );
  }

  async onApplicationShutdown(): Promise<void> {
    this.running = false;
    this.shutdownController.abort();
  }

  private async run(): Promise<void> {
    this.running = true;
    while (this.running) {
      try {
        await this.tick();
      } catch (error) {
        this.forceSnapshot = true;
        await this.logger.warning(`publisher tick failed: ${getErrorMessage(error)}`, {
          appClassName: APP_CLASS_NAME,
          jobId: this.jobId,
        });
      }
      // signal-cancelled: an unsignalled sleep keeps the event loop referenced for a full push
      // interval after Nest's shutdown sweep, which strands the process.
      await sleep(this.config.pushIntervalSeconds * 1000, this.shutdownController.signal);
    }
  }

  async tick(): Promise<void> {
    const managerUrl = this.config.managerUrl;
    if (managerUrl === null) return;

    const owned = await this.resolver.listOwned();
    // Cold start: an empty set here is "bridge not warmed yet", not "no devices" — don't push it.
    if (owned.length === 0 && !this.hasSeenDevices) return;
    if (owned.length > 0) this.hasSeenDevices = true;

    const current = new Map(owned.map((device) => [device.device_id, JSON.stringify(device)]));
    const wantSnapshot = this.forceSnapshot || this.tickCount % this.config.snapshotEveryTicks === 0;
    this.tickCount += 1;

    try {
      if (wantSnapshot) {
        await this.send('PUT', `${managerUrl}/api/targets`, { devices: owned });
      } else {
        for (const device of owned) {
          if (this.lastPushed.get(device.device_id) !== current.get(device.device_id)) {
            const { device_id, ...rest } = device;
            await this.send('PUT', `${managerUrl}/api/targets/${encodeURIComponent(device_id)}`, rest);
          }
        }
        for (const deviceId of this.lastPushed.keys()) {
          if (!current.has(deviceId)) {
            await this.send('DELETE', `${managerUrl}/api/targets/${encodeURIComponent(deviceId)}`);
          }
        }
      }
      this.lastPushed = current;
      this.forceSnapshot = false;
    } catch (error) {
      // A failed push forces a full snapshot next tick so the manager can't stay permanently stale.
      this.forceSnapshot = true;
      throw error;
    }
  }

  private async send(method: 'PUT' | 'DELETE', url: string, body?: unknown): Promise<void> {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`${method} ${url} -> ${res.status}`);
    }
  }
}
