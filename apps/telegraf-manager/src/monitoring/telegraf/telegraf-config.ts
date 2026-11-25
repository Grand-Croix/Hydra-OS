import {
  TELEGRAF_DEFAULT_INTERVAL_SECONDS,
  TELEGRAF_DEFAULT_SNMP_TIMEOUT_SECONDS,
  TELEGRAF_INTERVAL_GROUPS,
  type ZoneTelegrafConfig,
} from '@repo/monitoring-common';

import { loadTelegrafManagerConfig } from '../../config/telegraf-manager.config';

import { DEFAULT_SCRAPE_TIMEOUT, type RenderConfig, type RenderGroup } from './telegraf-config-renderer.service';
import type { TelegrafConfigWriterConfig } from './telegraf-config-writer.service';

// the zone settings the zone controller forwarded, with the addendum already validated and re-serialised
// (null if rejected)
export interface AppliedZoneConfig {
  readonly config: ZoneTelegrafConfig;
  readonly addendum: string | null;
}

function parseIntSeconds(name: string, value: string): number {
  if (!/^\s*\d+\s*$/.test(value)) {
    throw new Error(`${name} must be a non-negative integer number of seconds, got ${JSON.stringify(value)}`);
  }
  return Number.parseInt(value.trim(), 10);
}

// Resolved base cadence (seconds) per group. The collect path reads these to throttle a `degraded`
// device to 1/3 cadence — the same knob the renderer uses, so render and throttle can't drift.
export function buildGroupIntervalSeconds(env: NodeJS.ProcessEnv = process.env): Record<RenderGroup, number> {
  const out = { ...TELEGRAF_DEFAULT_INTERVAL_SECONDS };
  for (const group of TELEGRAF_INTERVAL_GROUPS) {
    const name = `TELEGRAF_INTERVAL_${group.toUpperCase()}`;
    const raw = env[name];
    if (raw !== undefined) out[group] = parseIntSeconds(name, raw);
  }
  return out;
}

// zone settings override the env/default base field by field; a null zone value keeps the base
export function withZoneIntervalSeconds(
  base: Readonly<Record<RenderGroup, number>>,
  zone: AppliedZoneConfig | null,
): Record<RenderGroup, number> {
  const out = { ...base };
  for (const group of TELEGRAF_INTERVAL_GROUPS) out[group] = zone?.config.intervalsSeconds[group] ?? base[group];
  return out;
}

export function withZoneConfig(base: RenderConfig, zone: AppliedZoneConfig | null): RenderConfig {
  if (zone === null) return base;
  const { config } = zone;
  const intervals = { ...base.intervals };
  for (const group of TELEGRAF_INTERVAL_GROUPS) {
    const seconds = config.intervalsSeconds[group];
    if (seconds !== null) intervals[group] = `${seconds}s`;
  }
  return {
    ...base,
    intervals,
    timeout: config.snmpTimeoutSeconds === null ? base.timeout : `${config.snmpTimeoutSeconds}s`,
    scrape_timeout: config.scrapeTimeoutSeconds === null ? base.scrape_timeout : `${config.scrapeTimeoutSeconds}s`,
    ping_count: config.pingCount ?? base.ping_count,
    addendum: zone.addendum,
    disabled_sources: config.disabledSources ?? [],
  };
}

function buildGroupIntervals(env: NodeJS.ProcessEnv): Record<RenderGroup, string> {
  const seconds = buildGroupIntervalSeconds(env);
  const out = {} as Record<RenderGroup, string>;
  for (const group of Object.keys(seconds) as RenderGroup[]) out[group] = `${seconds[group]}s`;
  return out;
}

export function buildWriterConfig(env: NodeJS.ProcessEnv = process.env): TelegrafConfigWriterConfig {
  const cfg = loadTelegrafManagerConfig(env);
  return {
    outputPath: cfg.outputConfPath,
    fileGid: cfg.confGid,
    renderConfig: {
      // /ping (ICMP) stays on the zone controller (address resolution + ping); /device/sensors is the manager.
      zctrl_api_url: cfg.zctrlApiUrl,
      sensors_base_url: env.TELEGRAF_SCRAPE_BASE_URL ?? `http://${cfg.host}:${cfg.port}`,
      timeout: env.TELEGRAF_HTTP_TIMEOUT ?? `${TELEGRAF_DEFAULT_SNMP_TIMEOUT_SECONDS}s`,
      scrape_timeout: env.TELEGRAF_SCRAPE_TIMEOUT ?? DEFAULT_SCRAPE_TIMEOUT,
      ping_count: cfg.pingCount,
      intervals: buildGroupIntervals(env),
    },
    pollIntervalSeconds: cfg.pollIntervalSeconds,
  };
}
