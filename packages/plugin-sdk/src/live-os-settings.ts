/** Host-provided token for the platform live OS default.
 * Trust boundary matches `PLUGIN_DEVICE_OPS_REQUESTS` — the plugin must gate callers itself. */
export const PLUGIN_LIVE_OS_SETTINGS = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_LIVE_OS_SETTINGS');

export interface PluginLiveOsOption {
  /** Live OS layer slug. */
  slug: string;
  /** Layer name from the layer manifest. */
  name: string;
}

export interface PluginPlatformLiveOs {
  /** Live OS the platform setting names; null when no platform default is set. */
  defaultLiveOs: string | null;
  /** Live OS that zones without their own setting boot. */
  effective: string;
  /** Live OS layers present in the layer catalog. */
  options: PluginLiveOsOption[];
}

export interface PluginSetPlatformLiveOsRequest {
  /** New platform live OS slug; null returns to the built-in default. */
  liveOs: string | null;
  /** Email written to the host audit log line. */
  triggeredByEmail: string;
}

export interface PluginLiveOsSettings {
  getPlatformLiveOs(): Promise<PluginPlatformLiveOs>;
  setPlatformLiveOs(input: PluginSetPlatformLiveOsRequest): Promise<PluginPlatformLiveOs>;
}
