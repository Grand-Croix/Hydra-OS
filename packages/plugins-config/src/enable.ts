import type { PackageKey } from './discover.js';
import type { LoadedHydraosConfig } from './hydraos-config.js';
import { overlayKey, readOverlay } from './overlay.js';

type EnableKey = Pick<PackageKey, 'name' | 'meta'>;

// overlay > config entry > meta.enable, without a manifest: when-configured needs the settings schema to decide.
export function enableOf(
  config: LoadedHydraosConfig,
  env: NodeJS.ProcessEnv,
): (key: EnableKey) => boolean | 'when-configured' {
  const overlay = readOverlay(env);
  const configured = new Map(config.plugins.map((entry) => [entry.package, entry.enabled]));
  return ({ name, meta }) => overlay.get(overlayKey(meta.id))?.enabled ?? configured.get(name) ?? meta.enable;
}
