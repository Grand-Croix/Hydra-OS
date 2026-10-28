import type { PluginManifest } from '@hydrahost/plugin-sdk';
import { Logger } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { z } from 'zod';

import { errnoCode, MODULE_ABSENT_CODES } from './module-errors.js';

const LOCAL_PLUGINS_FILENAME = 'hydraos.config.json';

type RequireFn = (specifier: string) => unknown;

interface PluginLoadLogger {
  warn(message: string): void;
}

export interface LoadLocalPluginEntriesOptions {
  requireFn?: RequireFn;
  filePath?: string;
  env?: NodeJS.ProcessEnv;
  readText?: (filePath: string) => string | undefined;
  claimedIds?: ReadonlySet<string>;
  claimedPackages?: ReadonlySet<string>;
  logger?: PluginLoadLogger;
}

export interface LocalPluginEntry {
  plugin: PluginManifest<z.ZodTypeAny | undefined>;
  enabled: boolean;
  settings: Record<string, unknown>;
}

const registryLogger = new Logger('plugins-config');
const defaultLogger: PluginLoadLogger = {
  warn(message) {
    registryLogger.warn(message);
  },
};

const nodePackageNameSchema = z.string().refine(isNodePackageSpecifier, {
  message: 'must be a Node package name, not a filesystem path or node:/file: URL',
});

const localPluginsFileSchema = z.object({
  plugins: z.array(
    z.object({
      package: nodePackageNameSchema,
      enabled: z.boolean().default(true),
      settings: z.record(z.unknown()).default({}),
    }),
  ),
});

type LocalPluginsFile = z.infer<typeof localPluginsFileSchema>;

export function loadLocalPluginEntries(options: LoadLocalPluginEntriesOptions = {}): LocalPluginEntry[] {
  const filePath = options.filePath ?? resolveLocalPluginsPath(options.env);
  const raw = readPluginConfigText(filePath, options.readText);
  if (raw === undefined) return [];

  const file = parsePluginConfig(filePath, raw);
  assertUniquePackages(filePath, file);

  const requireFn = options.requireFn ?? createRequire(import.meta.url);
  const logger = options.logger ?? defaultLogger;
  const claimedPackages = options.claimedPackages ?? new Set<string>();
  const claimedIds = options.claimedIds ?? new Set<string>();
  const resolved: ResolvedLocalPlugin[] = [];

  for (const entry of file.plugins) {
    if (claimedPackages.has(entry.package)) {
      logger.warn(`plugin ${entry.package} is already claimed by the explicit registry; skipping`);
      continue;
    }
    resolved.push({
      packageName: entry.package,
      enabled: entry.enabled,
      settings: entry.settings,
      manifest: loadManifest(requireFn, entry.package),
    });
  }

  assertUniqueIds(filePath, resolved);

  const entries: LocalPluginEntry[] = [];
  for (const entry of resolved) {
    if (claimedIds.has(entry.manifest.id)) {
      logger.warn(
        `plugin ${entry.packageName} id "${entry.manifest.id}" is already claimed by the explicit registry; skipping`,
      );
      continue;
    }
    if (entry.enabled) validateSettings(entry.manifest, entry.settings);
    entries.push({ plugin: entry.manifest, enabled: entry.enabled, settings: entry.settings });
  }
  return entries;
}

interface ResolvedLocalPlugin {
  packageName: string;
  enabled: boolean;
  settings: Record<string, unknown>;
  manifest: PluginManifest<z.ZodTypeAny | undefined>;
}

function resolveLocalPluginsPath(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): string {
  const override = env.BROKKR_PLUGINS_FILE?.trim() ?? '';
  if (override !== '') return override;
  return join(cwd, LOCAL_PLUGINS_FILENAME);
}

function readPluginConfigText(
  filePath: string,
  readText: LoadLocalPluginEntriesOptions['readText'],
): string | undefined {
  if (readText) return readText(filePath);
  try {
    return readFileSync(filePath, 'utf8');
  } catch (err) {
    if (errnoCode(err) === 'ENOENT') return undefined;
    throw new Error(`Failed to read plugin config ${filePath}: ${errorMessage(err)}`);
  }
}

function parsePluginConfig(filePath: string, raw: string): LocalPluginsFile {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid plugin config ${filePath}: ${errorMessage(err)}`);
  }
  const parsed = localPluginsFileSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`Invalid plugin config ${filePath}:\n${formatZodIssues(parsed.error)}`);
  }
  return parsed.data;
}

function assertUniquePackages(filePath: string, file: LocalPluginsFile): void {
  const seen = new Set<string>();
  for (const entry of file.plugins) {
    if (seen.has(entry.package)) {
      throw new Error(`Invalid plugin config ${filePath}: package "${entry.package}" is listed twice`);
    }
    seen.add(entry.package);
  }
}

function assertUniqueIds(filePath: string, entries: readonly ResolvedLocalPlugin[]): void {
  const seen = new Map<string, string>();
  for (const entry of entries) {
    const previous = seen.get(entry.manifest.id);
    if (previous !== undefined) {
      throw new Error(
        `Invalid plugin config ${filePath}: plugin id "${entry.manifest.id}" is listed twice (${previous}, ${entry.packageName})`,
      );
    }
    seen.set(entry.manifest.id, entry.packageName);
  }
}

function loadManifest(requireFn: RequireFn, packageName: string): PluginManifest<z.ZodTypeAny | undefined> {
  let loaded: unknown;
  try {
    loaded = requireFn(packageName);
  } catch (err) {
    const code = errnoCode(err);
    if (code !== undefined && MODULE_ABSENT_CODES.has(code)) {
      throw new Error(`Plugin "${packageName}" is not installed`);
    }
    throw new Error(`Plugin "${packageName}" failed to load: ${errorMessage(err)}`);
  }
  return selectManifest(loaded, packageName);
}

interface ManifestExport {
  name: string;
  manifest: PluginManifest<z.ZodTypeAny | undefined>;
}

function selectManifest(loaded: unknown, packageName: string): PluginManifest<z.ZodTypeAny | undefined> {
  const exports = manifestExports(loaded);
  const unique: Array<{ names: string[]; manifest: PluginManifest<z.ZodTypeAny | undefined> }> = [];
  for (const entry of exports) {
    const existing = unique.find((candidate) => candidate.manifest === entry.manifest);
    if (existing) {
      existing.names.push(entry.name);
      continue;
    }
    unique.push({ names: [entry.name], manifest: entry.manifest });
  }
  if (unique.length === 0) {
    throw new Error(
      `Plugin "${packageName}" has no manifest export. Expected a plain object with string id and version.`,
    );
  }
  if (unique.length === 1) {
    const only = unique[0];
    if (!only) {
      throw new Error(
        `Plugin "${packageName}" has no manifest export. Expected a plain object with string id and version.`,
      );
    }
    return only.manifest;
  }
  const conventional = conventionalManifestExportName(packageName);
  const preferred =
    unique.find((candidate) => candidate.names.includes(conventional)) ??
    unique.find((candidate) => candidate.names.includes('default'));
  if (preferred) return preferred.manifest;
  const names = unique.flatMap((candidate) => candidate.names).join(', ');
  throw new Error(`Plugin "${packageName}" exports multiple manifests (${names}); export ${conventional} or default.`);
}

function manifestExports(loaded: unknown): ManifestExport[] {
  if (isPluginManifest(loaded)) return [{ name: 'default', manifest: loaded }];
  if (typeof loaded !== 'object' || loaded === null) return [];
  const nested: ManifestExport[] = [];
  for (const [name, value] of Object.entries(loaded)) {
    if (isPluginManifest(value)) nested.push({ name, manifest: value });
  }
  return nested;
}

function isPluginManifest(value: unknown): value is PluginManifest<z.ZodTypeAny | undefined> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  if (!('id' in value) || !('version' in value)) return false;
  return typeof value.id === 'string' && typeof value.version === 'string';
}

function conventionalManifestExportName(packageName: string): string {
  const slash = packageName.indexOf('/');
  const unscoped = packageName.startsWith('@') && slash !== -1 ? packageName.slice(slash + 1) : packageName;
  const base = unscoped.startsWith('plugin-') ? unscoped.slice('plugin-'.length) : unscoped;
  const camel = base.replace(/-([a-z])/g, (_match: string, letter: string) => letter.toUpperCase());
  return `${camel}Manifest`;
}

function validateSettings(manifest: PluginManifest<z.ZodTypeAny | undefined>, settings: Record<string, unknown>): void {
  const schema = manifest.configSchema;
  if (schema === undefined) return;
  if (!isZodSchema(schema)) {
    throw new Error(`Plugin "${manifest.id}" configSchema cannot validate settings`);
  }
  const parsed = schema.safeParse(settings);
  if (!parsed.success) {
    throw new Error(`Plugin "${manifest.id}" config validation failed:\n${formatZodIssues(parsed.error)}`);
  }
}

function isZodSchema(value: unknown): value is z.ZodTypeAny {
  if (typeof value !== 'object' || value === null) return false;
  if (!('safeParse' in value)) return false;
  return typeof value.safeParse === 'function';
}

function isNodePackageSpecifier(specifier: string): boolean {
  if (specifier.length === 0 || specifier !== specifier.trim() || /\s/.test(specifier)) return false;
  if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('\\')) return false;
  if (specifier.includes('\\') || specifier.includes(':')) return false;
  return !specifier.split('/').includes('..');
}

function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `  • ${issue.path.length > 0 ? issue.path.join('.') : '(root)'}: ${issue.message}`)
    .join('\n');
}

function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message !== '') return err.message;
  if (typeof err === 'string' && err !== '') return err;
  return 'Unknown error';
}
