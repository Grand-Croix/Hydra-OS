import type { PluginFrontendManifest } from '@hydrahost/plugin-sdk';

// operator-root frontends come through an untyped shim, so the barrel checks each one when the bundle loads.
export function rootFrontendManifest(value: unknown, packageName: string): PluginFrontendManifest {
  if (isFrontendManifest(value)) return value;
  throw new Error(`${packageName}: its frontend entry exports no frontend manifest under the expected name`);
}

function isFrontendManifest(value: unknown): value is PluginFrontendManifest {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'id' in value &&
    typeof value.id === 'string' &&
    'version' in value &&
    typeof value.version === 'string' &&
    'frontend' in value &&
    typeof value.frontend === 'function'
  );
}
