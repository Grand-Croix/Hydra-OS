export const PLUGIN_FIREWALL_RENDERER = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_FIREWALL_RENDERER');

/** Mirrors api-client's `FirewallFormat`; kept local so the plugin SDK remains dependency-free. */
export type PluginFirewallFormat = 'ufw' | 'iptables';

export interface PluginRenderFirewallRequest {
  deviceId: string;
  format: PluginFirewallFormat;
}

export interface PluginFirewallCommand {
  command: string;
  comment?: string;
}

export interface PluginFirewallBlock {
  id: string;
  title: string;
  description?: string;
  vpcOnly: boolean;
  commands: PluginFirewallCommand[];
}

export interface PluginRenderFirewallResult {
  deviceId: string;
  isVpc: boolean;
  format: PluginFirewallFormat;
  blocks: PluginFirewallBlock[];
}

/** Host-owned firewall renderer. Operator plugins must authenticate callers before invoking it. */
export interface PluginFirewallRenderer {
  renderForDevice(input: PluginRenderFirewallRequest): Promise<PluginRenderFirewallResult>;
}
