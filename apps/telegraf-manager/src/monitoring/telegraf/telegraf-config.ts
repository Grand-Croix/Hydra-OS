import { loadTelegrafManagerConfig } from '../../config/telegraf-manager.config';

import type { RenderGroup } from './telegraf-config-renderer.service';
import type { TelegrafConfigWriterConfig } from './telegraf-config-writer.service';

// Zabbix-derived tier cadences (seconds): liveness fast, telemetry mid, health slow, identity hourly.
const INTERVAL_DEFAULT_SECONDS: Record<RenderGroup, number> = {
  icmp: 60,
  chassis_status: 120,
  sensors: 300,
  health: 600,
  inventory: 3600,
  pdu_snmp: 300,
};

function parseIntSeconds(name: string, value: string): number {
  if (!/^\s*\d+\s*$/.test(value)) {
    throw new Error(`${name} must be a non-negative integer number of seconds, got ${JSON.stringify(value)}`);
  }
  return Number.parseInt(value.trim(), 10);
}

// Resolved base cadence (seconds) per group. The collect path reads these to throttle a `degraded`
// device to 1/3 cadence — the same knob the renderer uses, so render and throttle can't drift.
export function buildGroupIntervalSeconds(env: NodeJS.ProcessEnv = process.env): Record<RenderGroup, number> {
  const out = {} as Record<RenderGroup, number>;
  for (const group of Object.keys(INTERVAL_DEFAULT_SECONDS) as RenderGroup[]) {
    const name = `TELEGRAF_INTERVAL_${group.toUpperCase()}`;
    const raw = env[name];
    out[group] = raw === undefined ? INTERVAL_DEFAULT_SECONDS[group] : parseIntSeconds(name, raw);
  }
  return out;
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
    renderConfig: {
      // /ping (ICMP) stays on the bridge (address resolution + ping); /device/sensors is the manager.
      bridge_api_url: cfg.bridgeApiUrl,
      sensors_base_url: env.TELEGRAF_SCRAPE_BASE_URL ?? `http://${cfg.host}:${cfg.port}`,
      poll_interval: env.TELEGRAF_POLL_INTERVAL ?? '30s',
      timeout: env.TELEGRAF_HTTP_TIMEOUT ?? '10s',
      intervals: buildGroupIntervals(env),
    },
    pollIntervalSeconds: cfg.pollIntervalSeconds,
  };
}
