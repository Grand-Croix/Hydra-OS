import { Module } from '@nestjs/common';
import { DeviceContextModule } from '../device-context/device-context.module';
import { HostPluginFirewallRenderer } from './host-plugin-firewall-renderer';
import { FirewallService } from './service';

@Module({
  imports: [DeviceContextModule],
  providers: [FirewallService, HostPluginFirewallRenderer],
  exports: [FirewallService, HostPluginFirewallRenderer],
})
export class FirewallModule {}
