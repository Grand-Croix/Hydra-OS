/** Host-provided token that republishes a zone's zone controller DNS atoms from the hub database.
 * Trust boundary matches `PLUGIN_DEVICE_OPS_REQUESTS` — the plugin must gate callers itself. */
export const PLUGIN_DNS_REQUESTS = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_DNS_REQUESTS');

export interface PluginRepublishZoneDnsRequest {
  /** Zone whose DNS service config and DNS records atoms are re-derived and written. */
  zoneId: string;
}

export interface PluginDnsRepublishResult {
  /** False when a publish failed; the hub reconcile crons heal both atoms within a minute. */
  published: boolean;
}

export interface PluginDnsRequests {
  republishZone(input: PluginRepublishZoneDnsRequest): Promise<PluginDnsRepublishResult>;
}
