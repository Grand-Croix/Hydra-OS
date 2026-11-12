/** Host-provided token that rewrites a device's netplan atoms in the zone Redis.
 * Trust boundary matches `PLUGIN_NETPLAN_RENDERER` — the plugin must gate callers itself. */
export const PLUGIN_NETPLAN_PUBLISHER = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_NETPLAN_PUBLISHER');

export interface PluginNetplanAtomWrite {
  /** False when Redis already held a newer envelope. */
  written: boolean;
  reason?: 'stale';
}

export interface PluginNetplanRefreshResult {
  live: PluginNetplanAtomWrite;
  /** Null on non-VPC zones, where provisioning never publishes a deploy atom. */
  deploy: PluginNetplanAtomWrite | null;
}

export interface PluginNetplanPublisher {
  refreshForDevice(input: { deviceId: string }): Promise<PluginNetplanRefreshResult>;
}
