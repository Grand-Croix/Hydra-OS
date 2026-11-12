import { z } from 'zod';

import { type HydraosConfigEntry, labelEntry } from './hydraos-config.js';

const OVERLAY_VARIABLE = /^HYDRAOS_PLUGIN_(.+)_(ENABLED|SETTINGS)$/;

const overlaySettingsSchema = z.record(z.unknown());

export interface OverlayValue {
  enabled?: boolean;
  settings?: Record<string, unknown>;
  variables: string[];
}

export function overlayKey(id: string): string {
  return id.toUpperCase().replace(/[^A-Z0-9]/g, '_');
}

export function readOverlay(env: NodeJS.ProcessEnv): Map<string, OverlayValue> {
  const overlay = new Map<string, OverlayValue>();
  for (const [name, raw] of Object.entries(env)) {
    const match = OVERLAY_VARIABLE.exec(name);
    const key = match?.[1];
    if (key === undefined || raw === undefined || raw.trim() === '') continue;
    const value = overlay.get(key) ?? { variables: [] };
    if (match?.[2] === 'ENABLED') value.enabled = parseEnabled(name, raw);
    else value.settings = parseSettings(name, raw);
    value.variables.push(name);
    overlay.set(key, value);
  }
  return overlay;
}

export function overlayEntry(
  packageName: string,
  id: string,
  value: OverlayValue,
  labelOf: (variable: string) => string = (variable) => variable,
): HydraosConfigEntry {
  const prefix = `HYDRAOS_PLUGIN_${overlayKey(id)}`;
  const settingsLabel = labelOf(`${prefix}_SETTINGS`);
  return labelEntry(
    {
      package: packageName,
      ...(value.enabled === undefined ? {} : { enabled: value.enabled }),
      settings: value.settings ?? {},
    },
    // the package label names the variable that was set, so a settings-only overlay does not cite _ENABLED
    value.enabled === undefined ? settingsLabel : labelOf(`${prefix}_ENABLED`),
    settingsLabel,
  );
}

export function assertDistinctOverlayKeys(ids: readonly string[]): void {
  const owners = new Map<string, string>();
  for (const id of ids) {
    const key = overlayKey(id);
    const owner = owners.get(key);
    if (owner !== undefined && owner !== id) {
      throw new Error(`plugin ids "${owner}" and "${id}" both map to HYDRAOS_PLUGIN_${key}_*; rename one`);
    }
    owners.set(key, id);
  }
}

export function unmatchedOverlayVariables(
  overlay: ReadonlyMap<string, OverlayValue>,
  ids: readonly string[],
): string[] {
  const keys = new Set(ids.map(overlayKey));
  return [...overlay].flatMap(([key, value]) => (keys.has(key) ? [] : value.variables));
}

function parseEnabled(name: string, raw: string): boolean {
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  throw new Error(`${name} must be true or false, got "${raw}"`);
}

function parseSettings(name: string, raw: string): Record<string, unknown> {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    // V8 quotes part of the input in some parse errors, and settings can carry secrets.
    throw new Error(`${name} is not a JSON object: invalid JSON`);
  }
  const parsed = overlaySettingsSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`${name} is not a JSON object: ${parsed.error.issues[0]?.message ?? 'invalid value'}`);
  }
  return parsed.data;
}
