import {
  PLUGIN_DEVICE_OPS_REQUESTS,
  PLUGIN_FIREWALL_RENDERER,
  PLUGIN_LIFECYCLE,
  PLUGIN_LIFECYCLE_REQUESTS,
  PLUGIN_LIVE_OS_SETTINGS,
  PLUGIN_NETPLAN_PUBLISHER,
  PLUGIN_NETPLAN_RENDERER,
} from '@hydrahost/plugin-sdk';
import { Global, Module } from '@nestjs/common';

import { DeviceRecordModule } from 'src/brokkr-bridge/device-record/device-record.module';
import { HostPluginNetplanPublisher } from 'src/brokkr-bridge/netplan/host-plugin-netplan-publisher';
import { NetplanModule as BridgeNetplanModule } from 'src/brokkr-bridge/netplan/netplan.module';
import { HostPluginFirewallRenderer } from 'src/devices/firewall/host-plugin-firewall-renderer';
import { FirewallModule } from 'src/devices/firewall/module';
import { HostPluginNetplanRenderer } from 'src/devices/netplan/host-plugin-netplan-renderer';
import { NetplanModule } from 'src/devices/netplan/netplan.module';
import { HeartbeatMonitorModule } from 'src/heartbeat-monitor/heartbeat-monitor.module';
import { HostPluginDeviceOpsRequests } from './host-plugin-device-ops-requests';
import { HostPluginLifecycleControl } from './host-plugin-lifecycle-control';
import { HostPluginLifecycleRequests } from './host-plugin-lifecycle-requests';
import { HostPluginLiveOsSettings } from './host-plugin-live-os-settings';
import { LifecycleModule } from './lifecycle.module';

@Global()
@Module({
  imports: [
    LifecycleModule,
    NetplanModule,
    BridgeNetplanModule,
    FirewallModule,
    HeartbeatMonitorModule,
    DeviceRecordModule,
  ],
  providers: [
    HostPluginLifecycleControl,
    HostPluginLifecycleRequests,
    HostPluginDeviceOpsRequests,
    HostPluginNetplanRenderer,
    HostPluginNetplanPublisher,
    HostPluginFirewallRenderer,
    HostPluginLiveOsSettings,
    { provide: PLUGIN_LIFECYCLE, useExisting: HostPluginLifecycleControl },
    { provide: PLUGIN_LIFECYCLE_REQUESTS, useExisting: HostPluginLifecycleRequests },
    { provide: PLUGIN_DEVICE_OPS_REQUESTS, useExisting: HostPluginDeviceOpsRequests },
    { provide: PLUGIN_NETPLAN_RENDERER, useExisting: HostPluginNetplanRenderer },
    { provide: PLUGIN_NETPLAN_PUBLISHER, useExisting: HostPluginNetplanPublisher },
    { provide: PLUGIN_FIREWALL_RENDERER, useExisting: HostPluginFirewallRenderer },
    { provide: PLUGIN_LIVE_OS_SETTINGS, useExisting: HostPluginLiveOsSettings },
  ],
  exports: [
    PLUGIN_LIFECYCLE,
    PLUGIN_LIFECYCLE_REQUESTS,
    PLUGIN_DEVICE_OPS_REQUESTS,
    PLUGIN_NETPLAN_RENDERER,
    PLUGIN_NETPLAN_PUBLISHER,
    PLUGIN_FIREWALL_RENDERER,
    PLUGIN_LIVE_OS_SETTINGS,
  ],
})
export class PluginLifecycleControlModule {}
