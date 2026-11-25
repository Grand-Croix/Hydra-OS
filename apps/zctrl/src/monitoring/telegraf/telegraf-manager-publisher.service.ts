import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import {
  managerDeviceStatesResponseSchema,
  zoneTelegrafConfigSchema,
  type DeviceMonitoringState,
  type TierThresholds,
  type ZoneTelegrafConfig,
} from '@repo/monitoring-common';
import { isRecord } from '@repo/utils';

import { sleep } from '../../common/async/abortable';
import { getErrorMessage } from '../../common/error-utils';
import { setMonitoringTierThresholds } from '../common/monitoring-tier';
import type { TelegrafManagerPublisherConfig } from '../monitoring.config';

import type { OwnedDevice } from './owned-device.types';
import type {
  DeviceMonitoringStatePort,
  DiscoveryTiming,
  TelegrafConfigWriterLogger,
  ZoneTelegrafConfigEventsPort,
  ZoneTelegrafConfigPort,
} from './telegraf-config-writer.types';

const APP_CLASS_NAME = 'telegraf-manager-publisher';

// keyed by the timing field, so a new discovery knob cannot compile without naming its zone setting
const ZONE_TIMING_SECONDS = {
  activeDeviceRescanMs: 'activeDeviceRescanSeconds',
  unresolvedRetryMs: 'unresolvedRetrySeconds',
  snmpProbeMs: 'snmpProbeSeconds',
  stateRefreshMs: 'stateRefreshSeconds',
  stateTtlMs: 'stateTtlSeconds',
  halfOpenCooldownMs: 'halfOpenCooldownSeconds',
  targetRefreshMs: 'targetRefreshSeconds',
} as const satisfies Record<keyof DiscoveryTiming, keyof ZoneTelegrafConfig>;

type ZoneTimingField = (typeof ZONE_TIMING_SECONDS)[keyof DiscoveryTiming] | keyof TierThresholds;

export interface OwnedDevicesProvider {
  listOwned(timing: DiscoveryTiming): Promise<OwnedDevice[]>;
  invalidate?(deviceIds: readonly string[]): void;
}

export interface TelegrafManagerPublisherPorts {
  zoneConfig?: ZoneTelegrafConfigPort;
  zoneConfigEvents?: ZoneTelegrafConfigEventsPort;
  deviceStates?: DeviceMonitoringStatePort;
}

// Ships this zone controller's owned-device set to the co-located telegraf-manager (per-device PUT/DELETE on
// change plus a periodic full snapshot). Inert when managerUrl is null; the manager owns rendering.
@Injectable()
export class TelegrafManagerPublisherService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly shutdownController = new AbortController();
  private running = false;
  private tickCount = 0;
  private forceSnapshot = true;
  private hasSeenDevices = false;
  private lastPushed = new Map<string, string>();
  // the last atom value read; re-read only at startup and when the hub announces a change
  private zoneConfigValue: unknown = null;
  private zoneConfigStale = true;
  private wake = new AbortController();
  private relayedStates = new Map<string, { state: DeviceMonitoringState; writtenAt: number }>();

  constructor(
    private readonly resolver: OwnedDevicesProvider,
    private readonly config: TelegrafManagerPublisherConfig,
    private readonly logger: TelegrafConfigWriterLogger,
    private readonly jobId: string = '',
    private readonly ports: TelegrafManagerPublisherPorts = {},
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.managerUrl === null) {
      void this.logger.info('telegraf-manager push disabled (TELEGRAF_MANAGER_URL unset)', {
        appClassName: APP_CLASS_NAME,
        jobId: this.jobId,
      });
      return;
    }
    this.ports.zoneConfigEvents?.start(
      () => this.onZoneConfigChanged(),
      (deviceIds) => this.onDevicesChanged(deviceIds),
    );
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
    await this.ports.zoneConfigEvents?.close();
  }

  // re-read the atom and push a snapshot now rather than at the next scheduled snapshot
  onZoneConfigChanged(): void {
    this.zoneConfigStale = true;
    this.forceSnapshot = true;
    this.wake.abort();
  }

  // the hub wrote these devices' telemetry or secret atoms: resolve them again now rather than on the refresh timer
  onDevicesChanged(deviceIds: readonly string[]): void {
    this.resolver.invalidate?.(deviceIds);
    this.wake.abort();
  }

  private async run(): Promise<void> {
    this.running = true;
    while (this.running) {
      this.wake = new AbortController();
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
      await sleep(
        this.config.pushIntervalSeconds * 1000,
        AbortSignal.any([this.shutdownController.signal, this.wake.signal]),
      );
    }
  }

  async tick(): Promise<void> {
    const managerUrl = this.config.managerUrl;
    if (managerUrl === null) return;

    const zoneConfig = await this.currentZoneConfig();
    // per field, so one malformed setting falls back alone instead of discarding the zone's others
    const zoneValue = (field: ZoneTimingField): number | null => {
      const parsed = zoneTelegrafConfigSchema.shape[field].safeParse(
        isRecord(zoneConfig) ? zoneConfig[field] : undefined,
      );
      return parsed.success ? (parsed.data ?? null) : null;
    };
    const ms = (field: keyof DiscoveryTiming) => {
      const seconds = zoneValue(ZONE_TIMING_SECONDS[field]);
      return seconds === null ? this.config.timing[field] : seconds * 1000;
    };
    const disabled = zoneTelegrafConfigSchema.shape.disabledSources.safeParse(
      isRecord(zoneConfig) ? zoneConfig['disabledSources'] : undefined,
    );
    const snmpOff = disabled.success && (disabled.data ?? []).includes('snmp');
    const timing: DiscoveryTiming = {
      activeDeviceRescanMs: ms('activeDeviceRescanMs'),
      unresolvedRetryMs: ms('unresolvedRetryMs'),
      snmpProbeMs: snmpOff ? null : ms('snmpProbeMs'),
      stateRefreshMs: ms('stateRefreshMs'),
      stateTtlMs: ms('stateTtlMs'),
      halfOpenCooldownMs: ms('halfOpenCooldownMs'),
      targetRefreshMs: ms('targetRefreshMs'),
    };
    const threshold = (field: keyof TierThresholds) => zoneValue(field) ?? this.config.tierThresholds[field];
    setMonitoringTierThresholds({
      degradeAfter: threshold('degradeAfter'),
      unauthorizedAfter: threshold('unauthorizedAfter'),
      suspendAfter: threshold('suspendAfter'),
      recoverSuccesses: threshold('recoverSuccesses'),
    });

    const owned = await this.resolver.listOwned(timing);
    // Cold start: an empty set here is "zone controller not warmed yet", not "no devices" — don't push it.
    if (owned.length === 0 && !this.hasSeenDevices) return;
    if (owned.length > 0) this.hasSeenDevices = true;

    const current = new Map(owned.map((device) => [device.device_id, JSON.stringify(device)]));
    const wantSnapshot = this.forceSnapshot || this.tickCount % this.config.snapshotEveryTicks === 0;
    this.tickCount += 1;

    try {
      if (wantSnapshot) {
        await this.send(
          'PUT',
          `${managerUrl}/api/targets`,
          zoneConfig === null ? { devices: owned } : { devices: owned, zone_config: zoneConfig },
        );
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
    if (wantSnapshot) await this.relayStates(managerUrl, timing);
  }

  // a failed relay only delays the hub's view, so it never forces a snapshot or fails the tick
  // unchanged states are rewritten every stateRefreshMs so the hub's key outlives quiet periods
  private async relayStates(managerUrl: string, timing: DiscoveryTiming): Promise<void> {
    const { deviceStates } = this.ports;
    if (deviceStates === undefined) return;
    const { stateRefreshMs } = timing;
    // states are only rewritten on snapshot ticks, so a rewrite can land up to one snapshot late
    const rewriteMs = stateRefreshMs + this.config.snapshotEveryTicks * this.config.pushIntervalSeconds * 1000;
    // a zone refresh and an env TTL can cross; outliving two rewrites keeps a quiet device from flapping to no_data
    const crossed = timing.stateTtlMs <= rewriteMs;
    const ttlSeconds = Math.ceil((crossed ? rewriteMs * 2 : timing.stateTtlMs) / 1000);
    if (crossed) {
      await this.logger.warning(
        `device state TTL ${timing.stateTtlMs}ms does not outlive its rewrite every ${rewriteMs}ms; writing with ${ttlSeconds}s`,
        { appClassName: APP_CLASS_NAME, jobId: this.jobId },
      );
    }
    try {
      const res = await fetch(`${managerUrl}/api/monitoring/device/states`, {
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
      if (res.status < 200 || res.status >= 300) throw new Error(`GET device states -> ${res.status}`);
      const { devices } = managerDeviceStatesResponseSchema.parse(await res.json());
      const now = Date.now();
      const relayed = new Map<string, { state: DeviceMonitoringState; writtenAt: number }>();
      for (const [deviceId, tier] of Object.entries(devices)) {
        const prev = this.relayedStates.get(deviceId);
        if (prev !== undefined && prev.state.tier === tier && now - prev.writtenAt < stateRefreshMs) {
          relayed.set(deviceId, prev);
          continue;
        }
        const state = { tier, since: prev?.state.tier === tier ? prev.state.since : now };
        await deviceStates.write(deviceId, state, ttlSeconds, this.jobId);
        relayed.set(deviceId, { state, writtenAt: now });
      }
      this.relayedStates = relayed;
    } catch (error) {
      await this.logger.warning(`device state relay failed: ${getErrorMessage(error)}`, {
        appClassName: APP_CLASS_NAME,
        jobId: this.jobId,
      });
    }
  }

  // every snapshot carries the cached value so a restarted manager recovers it without a redis read;
  // a failed read keeps the cache and retries on the next tick.
  private async currentZoneConfig(): Promise<unknown> {
    const { zoneConfig } = this.ports;
    if (zoneConfig === undefined || !this.zoneConfigStale) return this.zoneConfigValue;
    try {
      this.zoneConfigValue = await zoneConfig.read(this.jobId);
      this.zoneConfigStale = false;
    } catch (error) {
      await this.logger.warning(`zone telegraf config read failed: ${getErrorMessage(error)}`, {
        appClassName: APP_CLASS_NAME,
        jobId: this.jobId,
      });
    }
    return this.zoneConfigValue;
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
