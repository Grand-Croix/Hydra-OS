import { join } from 'node:path';

import { z } from 'zod';

// Where the nunjucks template lives. Dev cwd is the app dir; the Docker image sets the env.
export function resolveAssetsDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.TELEGRAF_MANAGER_ASSETS_DIR ?? join(process.cwd(), 'assets');
}

const DEFAULT_PORT = 8090;
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_BRIDGE_API_URL = 'http://127.0.0.1:8080';
const DEFAULT_OUTPUT_CONF_PATH = '/local/telegraf.d/owned.conf';
const DEFAULT_POLL_INTERVAL_SECONDS = 10;

export const TELEGRAF_MANAGER_VERSION = process.env.TELEGRAF_MANAGER_VERSION ?? '0.1.0';

export interface TelegrafManagerConfig {
  readonly port: number;
  readonly host: string;
  // Loopback bridge-api this manager reads inventory from and proxies device access through.
  readonly bridgeApiUrl: string;
  readonly outputConfPath: string;
  readonly pollIntervalSeconds: number;
}

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(DEFAULT_PORT),
  HOST: z.string().min(1).default(DEFAULT_HOST),
  BRIDGE_API_URL: z.string().url().default(DEFAULT_BRIDGE_API_URL),
  TELEGRAF_OWNED_CONF_PATH: z.string().min(1).default(DEFAULT_OUTPUT_CONF_PATH),
  TELEGRAF_MANAGER_POLL_INTERVAL_SECONDS: z.coerce.number().positive().default(DEFAULT_POLL_INTERVAL_SECONDS),
});

export function loadTelegrafManagerConfig(env: NodeJS.ProcessEnv = process.env): TelegrafManagerConfig {
  const parsed = envSchema.parse(env);
  return {
    port: parsed.PORT,
    host: parsed.HOST,
    bridgeApiUrl: parsed.BRIDGE_API_URL.replace(/\/+$/, ''),
    outputConfPath: parsed.TELEGRAF_OWNED_CONF_PATH,
    pollIntervalSeconds: parsed.TELEGRAF_MANAGER_POLL_INTERVAL_SECONDS,
  };
}
