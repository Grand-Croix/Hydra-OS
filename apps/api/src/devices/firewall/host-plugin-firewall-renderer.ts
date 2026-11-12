import type {
  PluginFirewallRenderer,
  PluginRenderFirewallRequest,
  PluginRenderFirewallResult,
} from '@hydrahost/plugin-sdk';
import { Injectable } from '@nestjs/common';
import { FirewallService } from './service';

@Injectable()
export class HostPluginFirewallRenderer implements PluginFirewallRenderer {
  constructor(private readonly firewallService: FirewallService) {}

  renderForDevice(input: PluginRenderFirewallRequest): Promise<PluginRenderFirewallResult> {
    return this.firewallService.renderForDevice(input.deviceId, input.format);
  }
}
