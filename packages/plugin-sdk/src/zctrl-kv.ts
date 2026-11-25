// The registry key keeps its shipped spelling: it is the cross-version ABI between a host and
// whatever SDK copy a plugin shipped with, so changing it would orphan live registrations.
export const ZONE_CONTROLLER_PLUGIN_KV = Symbol.for('@hydrahost/plugin-sdk/BRIDGE_PLUGIN_KV');

export interface ZoneControllerPluginKv {
  get(key: string): Promise<string | null>;

  set(key: string, value: string, ttlSeconds?: number): Promise<void>;

  delete(key: string): Promise<boolean>;

  scan(pattern: string): Promise<string[]>;
}

/** @deprecated Use `ZONE_CONTROLLER_PLUGIN_KV`. */
export const BRIDGE_PLUGIN_KV: typeof ZONE_CONTROLLER_PLUGIN_KV = ZONE_CONTROLLER_PLUGIN_KV;
/** @deprecated Use `ZoneControllerPluginKv`. */
export type BridgePluginKv = ZoneControllerPluginKv;
