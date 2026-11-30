/** Cross-tenant IPAM write surface for plugins; host runs `runAsSystem` — callers must gate access. */
export const PLUGIN_IPAM_PROVISIONING = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_IPAM_PROVISIONING');

export type PluginIpamRole = 'PRIMARY' | 'MANAGEMENT';

export interface PluginCreatePrefixInput {
  /** Owning organization — host scopes the write via `runAsSystem`. */
  organizationId: string;
  /** Hydra OS zone UUID to attach the prefix to. */
  zoneId: string;
  /** CIDR network block (e.g. `10.0.0.0/24`). */
  prefix: string;
  /** Coarse IPAM role enum (`PRIMARY` data-plane / `MANAGEMENT` OOB). */
  role: PluginIpamRole;
  /** `IpamPrefixVlanRole` slug (`primary` / `management`) for netplan metrics. */
  prefixRoleSlug: 'primary' | 'management';
}

export interface PluginCreatedPrefix {
  id: string;
  prefix: string;
}

export interface PluginCreateIpAddressInput {
  organizationId: string;
  /** Host address; may include CIDR mask (e.g. `10.0.0.5/24`). */
  address: string;
}

export interface PluginCreatedIpAddress {
  id: string;
  address: string;
}

export interface PluginCreateIpRangeInput {
  organizationId: string;
  prefixId: string;
  start: string;
  end: string;
  purpose?: string;
}

export interface PluginCreatedIpRange {
  id: string;
  start: string;
  end: string;
}

export interface PluginIpamRollbackInput {
  organizationId: string;
  prefixIds: string[];
  ipAddressIds: string[];
  ipRangeIds: string[];
}

export interface PluginSetPrefixGatewayInput {
  organizationId: string;
  prefixId: string;
  gatewayIpId: string;
}

export interface PluginVrrpBinding {
  /** Zone controller device in the prefix's zone that binds the VIP. */
  bridgeId: string;
  /** That zone controller's own NIC name for the VIP. */
  iface: string;
}

export interface PluginSetPrefixVrrpVipInput {
  organizationId: string;
  prefixId: string;
  /** Existing IP address inside the prefix to advertise as the floating IP. */
  vrrpVipId: string;
  /** Replaces the prefix's bindings; zone controllers left out never bind the VIP. */
  bindings: PluginVrrpBinding[];
}

export interface PluginClearPrefixVrrpVipInput {
  organizationId: string;
  prefixId: string;
}

/** Host IPAM write surface used by managed operator plugins (zone controller request approve, etc.). */
export interface PluginIpamProvisioning {
  createPrefix(input: PluginCreatePrefixInput): Promise<PluginCreatedPrefix>;
  createIpAddress(input: PluginCreateIpAddressInput): Promise<PluginCreatedIpAddress>;
  setPrefixGateway(input: PluginSetPrefixGatewayInput): Promise<void>;
  createIpRange(input: PluginCreateIpRangeInput): Promise<PluginCreatedIpRange>;
  /** Soft-delete rows created during a failed multi-step provision (best-effort compensation). */
  rollbackProvisioned(input: PluginIpamRollbackInput): Promise<void>;
  /** Same rules and zone controller publish as the tenant VRRP route: a zoned PRIMARY prefix, a VIP inside it, zone controllers of its zone. */
  setPrefixVrrpVip(input: PluginSetPrefixVrrpVipInput): Promise<void>;
  /** Clears the VIP and its bindings and withdraws it from the zone's zone controllers. */
  clearPrefixVrrpVip(input: PluginClearPrefixVrrpVipInput): Promise<void>;
}
