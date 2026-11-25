import { join } from 'node:path';

import type { LogLevel } from '@nestjs/common';
import {
  DEFAULT_TIER_THRESHOLDS,
  redfishTlsVerifyFrom,
  TELEGRAF_DEFAULT_HALF_OPEN_COOLDOWN_SECONDS,
  TELEGRAF_DEFAULT_IPMI_HOST_CONCURRENCY,
  TELEGRAF_DEFAULT_PING_COUNT,
  TELEGRAF_DEFAULT_PROBE_TIMEOUT_SECONDS,
  TELEGRAF_DEFAULT_REDFISH_HOST_CONCURRENCY,
  type HostConcurrencyLimits,
  type TierThresholds,
} from '@repo/monitoring-common';
import { LOG_LEVEL_NAMES, resolveNestLogLevels } from '@repo/utils';
import { z } from 'zod';

// Where the nunjucks template lives. Dev cwd is the app dir; the Docker image sets the env.
export function resolveAssetsDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.TELEGRAF_MANAGER_ASSETS_DIR ?? join(process.cwd(), 'assets');
}

const DEFAULT_PORT = 8090;
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_BRIDGE_API_URL = 'http://127.0.0.1:8080';
const DEFAULT_OUTPUT_CONF_PATH = '/local/telegraf.d/owned.conf';
// the official telegraf image drops to this group before loading the config
const DEFAULT_CONF_GID = 999;
const DEFAULT_POLL_INTERVAL_SECONDS = 10;

export const TELEGRAF_MANAGER_VERSION = process.env.TELEGRAF_MANAGER_VERSION ?? '0.1.0';

export interface TelegrafManagerConfig {
  readonly port: number;
  readonly host: string;
  // Loopback zone controller this manager reads inventory from and proxies device access through.
  readonly zctrlApiUrl: string;
  // shared secret the zone controller's credential routes require; unset means it refuses them
  readonly credentialsToken: string | undefined;
  // verify bmc certificates on direct redfish calls; mirrors the zone controller's REDFISH_TLS_VERIFY
  readonly redfishTlsVerify: boolean;
  readonly outputConfPath: string;
  // group given read access to the rendered config when the manager runs as root
  readonly confGid: number;
  readonly pollIntervalSeconds: number;
  // fallback when the zone leaves it unset; matches the zone controller's env var name
  readonly halfOpenCooldownSeconds: number;
  // fallbacks when the zone leaves them unset; tier and concurrency env names match the zone controller's
  readonly pingCount: number;
  readonly tierThresholds: TierThresholds;
  readonly hostConcurrency: HostConcurrencyLimits;
  readonly probeTimeoutSeconds: number;
  // nest levels to print, from LOG_LEVEL
  readonly logLevels: LogLevel[];
}

const count = (fallback: number) => z.coerce.number().int().min(1).max(20).default(fallback);

const envSchema = z.object({
  // an unknown level fails the boot rather than silently printing everything
  LOG_LEVEL: z
    .string()
    .default('info')
    .transform((level, ctx): LogLevel[] => {
      const levels = resolveNestLogLevels(level);
      if (levels) return levels;
      ctx.addIssue({ code: 'custom', message: `LOG_LEVEL must be one of ${LOG_LEVEL_NAMES.join(', ')}` });
      return z.NEVER;
    }),
  PORT: z.coerce.number().int().positive().default(DEFAULT_PORT),
  HOST: z.string().min(1).default(DEFAULT_HOST),
  BRIDGE_API_URL: z.string().url().default(DEFAULT_BRIDGE_API_URL),
  BRIDGE_CREDENTIALS_TOKEN: z.string().min(1).optional(),
  REDFISH_TLS_VERIFY: z.string().optional(),
  TELEGRAF_OWNED_CONF_PATH: z.string().min(1).default(DEFAULT_OUTPUT_CONF_PATH),
  TELEGRAF_CONF_GID: z.coerce.number().int().nonnegative().default(DEFAULT_CONF_GID),
  TELEGRAF_MANAGER_POLL_INTERVAL_SECONDS: z.coerce.number().positive().default(DEFAULT_POLL_INTERVAL_SECONDS),
  TELEGRAF_HALF_OPEN_COOLDOWN_SECONDS: z.coerce
    .number()
    .int()
    .min(30)
    .max(3600)
    .default(TELEGRAF_DEFAULT_HALF_OPEN_COOLDOWN_SECONDS),
  TELEGRAF_PING_COUNT: count(TELEGRAF_DEFAULT_PING_COUNT),
  TELEGRAF_TIER_DEGRADE_AFTER: count(DEFAULT_TIER_THRESHOLDS.degradeAfter),
  TELEGRAF_TIER_UNAUTHORIZED_AFTER: count(DEFAULT_TIER_THRESHOLDS.unauthorizedAfter),
  TELEGRAF_TIER_SUSPEND_AFTER: count(DEFAULT_TIER_THRESHOLDS.suspendAfter),
  TELEGRAF_TIER_RECOVER_SUCCESSES: count(DEFAULT_TIER_THRESHOLDS.recoverSuccesses),
  MONITORING_HOST_REDFISH_CONCURRENCY: z.coerce
    .number()
    .int()
    .min(1)
    .max(16)
    .default(TELEGRAF_DEFAULT_REDFISH_HOST_CONCURRENCY),
  MONITORING_HOST_IPMI_CONCURRENCY: z.coerce
    .number()
    .int()
    .min(1)
    .max(8)
    .default(TELEGRAF_DEFAULT_IPMI_HOST_CONCURRENCY),
  TELEGRAF_PROBE_TIMEOUT_SECONDS: z.coerce
    .number()
    .int()
    .min(1)
    .max(120)
    .default(TELEGRAF_DEFAULT_PROBE_TIMEOUT_SECONDS),
});

export function loadTelegrafManagerConfig(env: NodeJS.ProcessEnv = process.env): TelegrafManagerConfig {
  const parsed = envSchema.parse(env);
  return {
    port: parsed.PORT,
    host: parsed.HOST,
    zctrlApiUrl: parsed.BRIDGE_API_URL.replace(/\/+$/, ''),
    credentialsToken: parsed.BRIDGE_CREDENTIALS_TOKEN,
    redfishTlsVerify: redfishTlsVerifyFrom(parsed.REDFISH_TLS_VERIFY),
    outputConfPath: parsed.TELEGRAF_OWNED_CONF_PATH,
    confGid: parsed.TELEGRAF_CONF_GID,
    pollIntervalSeconds: parsed.TELEGRAF_MANAGER_POLL_INTERVAL_SECONDS,
    halfOpenCooldownSeconds: parsed.TELEGRAF_HALF_OPEN_COOLDOWN_SECONDS,
    pingCount: parsed.TELEGRAF_PING_COUNT,
    tierThresholds: {
      degradeAfter: parsed.TELEGRAF_TIER_DEGRADE_AFTER,
      unauthorizedAfter: parsed.TELEGRAF_TIER_UNAUTHORIZED_AFTER,
      suspendAfter: parsed.TELEGRAF_TIER_SUSPEND_AFTER,
      recoverSuccesses: parsed.TELEGRAF_TIER_RECOVER_SUCCESSES,
    },
    hostConcurrency: {
      redfish: parsed.MONITORING_HOST_REDFISH_CONCURRENCY,
      ipmi: parsed.MONITORING_HOST_IPMI_CONCURRENCY,
    },
    probeTimeoutSeconds: parsed.TELEGRAF_PROBE_TIMEOUT_SECONDS,
    logLevels: parsed.LOG_LEVEL,
  };
}
