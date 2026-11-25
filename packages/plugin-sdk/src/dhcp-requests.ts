/** Host-provided token that republishes the bridge DHCP config atoms from the hub database.
 * Trust boundary matches `PLUGIN_DEVICE_OPS_REQUESTS` — the plugin must gate callers itself. */
export const PLUGIN_DHCP_REQUESTS = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_DHCP_REQUESTS');

export interface PluginRepublishPrefixDhcpRequest {
  /** Prefix whose DHCP atom is re-derived and written, or cleared when the prefix no longer serves DHCP. */
  prefixId: string;
}

export interface PluginRepublishZoneDhcpOpsRequest {
  /** Zone whose DHCP/VRRP tuning atom is re-derived and written. */
  zoneId: string;
}

export interface PluginDhcpRepublishResult {
  /** False when the publish failed; the hub reconcile cron heals the atom within a minute. */
  published: boolean;
}

export interface PluginListPrefixDhcpReservationsRequest {
  /** Prefix whose derived DHCP reservations (device-interface MAC to IP) are listed. */
  prefixId: string;
}

export interface PluginDhcpRequests {
  /** Resolves to the host's `DhcpReservation` rows for the prefix in any organization, which the caller parses. */
  listPrefixReservations(input: PluginListPrefixDhcpReservationsRequest): Promise<unknown[]>;
  republishPrefix(input: PluginRepublishPrefixDhcpRequest): Promise<PluginDhcpRepublishResult>;
  republishZoneOps(input: PluginRepublishZoneDhcpOpsRequest): Promise<PluginDhcpRepublishResult>;
}
