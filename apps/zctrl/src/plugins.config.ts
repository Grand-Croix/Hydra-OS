import bridgeHelloWorld from '@hydrahost/bridge-plugin-hello-world';
import { definePluginsConfig, type PluginConfigEntry, type PluginManifest } from '@hydrahost/plugin-sdk';
import { Logger } from '@nestjs/common';
import { createRequire } from 'node:module';
import type { z } from 'zod';

import { getErrorMessage } from './common/error-utils';

const helloWorldEnabled = (process.env.BRIDGE_PLUGIN_HELLO_WORLD_ENABLED ?? '').trim().toLowerCase() === 'true';

type OptionalEntry = PluginConfigEntry<PluginManifest<z.ZodTypeAny>>;
type RequireFn = (specifier: string) => unknown;
type Env = Record<string, string | undefined>;
export interface PluginsConfigLogger {
  warn(message: string): void;
  error(message: string): void;
}

interface OptionalPluginSpec {
  specifier: string;
  manifestExport: string;
  flagName: string;
  enabled: boolean;
}

const MODULE_ABSENT_CODES = new Set(['MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND']);

function envFlag(env: Env, name: string): boolean {
  return (env[name] ?? '').trim().toLowerCase() === 'true';
}

function envList(value: string | undefined): string[] | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

// An unrecognised value is passed through so the plugin's config schema rejects it at boot.
function envBoolean(value: string | undefined): boolean | string | undefined {
  const normalized = (value ?? '').trim().toLowerCase();
  if (normalized === '') return undefined;
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  return value;
}

function envNumber(value: string | undefined): number | undefined {
  return value === undefined || value.trim() === '' ? undefined : Number(value);
}

// The UFM credential comes from this zone controller's own environment and never leaves it: the hub has
// no source for it, and a job payload or result would carry it back to the hub.
export function ufmZctrlSettings(env: Env): { bridge: Record<string, unknown> } {
  const urls = envList(env.UFM_URLS);
  const tlsVerify = envBoolean(env.UFM_TLS_VERIFY);
  const caFile = env.UFM_CA_FILE?.trim();
  const requestTimeoutMs = envNumber(env.UFM_REQUEST_TIMEOUT_MS);
  const verifyAttempts = envNumber(env.UFM_VERIFY_ATTEMPTS);
  const verifyIntervalMs = envNumber(env.UFM_VERIFY_INTERVAL_MS);
  const supportedMajors = envList(env.UFM_SUPPORTED_MAJORS)?.map(Number);
  return {
    bridge: {
      username: env.UFM_USERNAME ?? '',
      password: env.UFM_PASSWORD ?? '',
      ...(urls === undefined ? {} : { urls }),
      ...(tlsVerify === undefined ? {} : { tlsVerify }),
      ...(caFile === undefined || caFile === '' ? {} : { caFile }),
      ...(requestTimeoutMs === undefined ? {} : { requestTimeoutMs }),
      ...(verifyAttempts === undefined ? {} : { verifyAttempts }),
      ...(verifyIntervalMs === undefined ? {} : { verifyIntervalMs }),
      ...(supportedMajors === undefined ? {} : { supportedMajors }),
    },
  };
}

function isPluginManifest(value: unknown): value is PluginManifest<z.ZodTypeAny> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'version' in value &&
    typeof value.version === 'string'
  );
}

function errnoCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null || !('code' in err)) return undefined;
  return typeof err.code === 'string' ? err.code : undefined;
}

// An absent package is silent only while its flag is off: with the flag on, the hub will enqueue this
// plugin's sagas and they would fail on this zone controller, so the operator has to hear about it at boot.
function loadOptionalManifest(
  requireFn: RequireFn,
  spec: OptionalPluginSpec,
  logger: PluginsConfigLogger,
): PluginManifest<z.ZodTypeAny> | null {
  const { specifier, manifestExport, flagName, enabled } = spec;
  let mod: unknown;
  try {
    mod = requireFn(specifier);
  } catch (err) {
    const code = errnoCode(err);
    const absent = code !== undefined && MODULE_ABSENT_CODES.has(code);
    if (enabled) {
      logger.error(
        `zone controller plugin ${specifier} is enabled by ${flagName} but cannot be loaded (${getErrorMessage(err)}); ` +
          'its sagas will fail on this zone controller',
      );
    } else if (!absent) {
      logger.warn(
        `zone controller plugin ${specifier} present but failed to load (${code ?? getErrorMessage(err)}); skipping`,
      );
    }
    return null;
  }
  const manifest = typeof mod === 'object' && mod !== null && manifestExport in mod ? mod[manifestExport] : undefined;
  if (!isPluginManifest(manifest)) {
    const message = `zone controller plugin ${specifier} loaded but has no '${manifestExport}' export; skipping`;
    if (enabled) logger.error(message);
    else logger.warn(message);
    return null;
  }
  return manifest;
}

export function loadOptionalZctrlPluginEntries(
  env: Env = process.env,
  requireFn: RequireFn = createRequire(__filename),
  logger: PluginsConfigLogger = new Logger('plugins-config'),
): OptionalEntry[] {
  const entries: OptionalEntry[] = [];
  const ufmEnabled = envFlag(env, 'BRIDGE_PLUGIN_UFM_ENABLED');
  // sync-sentinel: dynamic require — absence must be a caught runtime miss. Do not statically import.
  const ufm = loadOptionalManifest(
    requireFn,
    {
      specifier: '@hydrahost/plugin-ufm',
      manifestExport: 'ufmManifest',
      flagName: 'BRIDGE_PLUGIN_UFM_ENABLED',
      enabled: ufmEnabled,
    },
    logger,
  );
  if (ufm !== null) {
    entries.push({ plugin: ufm, enabled: ufmEnabled, settings: ufmZctrlSettings(env) });
  }
  return entries;
}

const zctrlPluginsConfig = [
  ...definePluginsConfig([
    {
      plugin: bridgeHelloWorld,
      enabled: helloWorldEnabled,
      settings: {},
    },
  ]),
  ...loadOptionalZctrlPluginEntries(),
];

export default zctrlPluginsConfig;
