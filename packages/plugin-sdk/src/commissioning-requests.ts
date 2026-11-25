/** Host-provided token that runs the hub's zone commissioning flow as the zone's own org.
 * Trust boundary matches `PLUGIN_DEVICE_OPS_REQUESTS` — the plugin must gate callers itself. */
export const PLUGIN_COMMISSIONING_REQUESTS = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_COMMISSIONING_REQUESTS');

/** Route names of the hub's commissioning contract (`commissioningRoutes` in `@repo/api-client`). */
export const PLUGIN_COMMISSIONING_OPERATIONS = [
  'scanZoneManagementSubnets',
  'listZoneManagementSubnets',
  'pollCommissioningScan',
  'enrichCommissioningDevice',
  'pollCommissioningEnrichment',
  'cancelCommissioningEnrichment',
  'refreshCommissioningEnrichment',
  'validateCommissioning',
  'commissionDevices',
  'getCommissioningProgress',
  'acknowledgeCommissioning',
  'retryCommissioning',
  'retryCommissioningStep',
  'cancelCommissioning',
  'getCommissioningPreflight',
  'getCommissioningBootTrail',
  'listCommissioningAttempts',
  'listCommissioningAttemptEvents',
  'getCommissioningAttemptLogs',
] as const;
export type PluginCommissioningOperation = (typeof PLUGIN_COMMISSIONING_OPERATIONS)[number];

export interface PluginCommissioningRequest {
  /** Commissioning contract route to run. */
  operation: PluginCommissioningOperation;
  /** That route's path params, always including `zoneId`. */
  params: Record<string, string>;
  /** That route's body, in its contract shape; the host validates it. */
  body?: unknown;
  /** That route's query, in its contract shape; the host validates it. */
  query?: unknown;
}

export interface PluginCommissioningRequests {
  /** Runs one commissioning route in any zone and resolves to that route's 200 body, which the caller parses. */
  request(input: PluginCommissioningRequest): Promise<unknown>;
}
