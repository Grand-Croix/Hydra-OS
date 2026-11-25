import { PLUGIN_EVENT_BUS, type PluginEventBus } from '@hydrahost/plugin-sdk';
import { Global, Inject, Module, type OnModuleInit } from '@nestjs/common';

import zctrlPluginsConfig from '../plugins.config.js';

import { activePluginRoster, setActiveZctrlPlugins } from './active-plugins-holder.js';
import { buildZctrlPluginConfigProviders } from './zctrl-plugin-config-providers.js';
import { HostZctrlPluginEventBus } from './zctrl-plugin-event-bus.js';
import { setZctrlPluginEventBus } from './zctrl-plugin-event-holder.js';

const pluginConfigProviders = buildZctrlPluginConfigProviders(zctrlPluginsConfig);
const pluginConfigTokens = pluginConfigProviders.map((provider) =>
  typeof provider === 'object' && 'provide' in provider ? provider.provide : provider,
);

setActiveZctrlPlugins(activePluginRoster(zctrlPluginsConfig));

@Global()
@Module({
  providers: [{ provide: PLUGIN_EVENT_BUS, useFactory: () => new HostZctrlPluginEventBus() }, ...pluginConfigProviders],
  exports: [PLUGIN_EVENT_BUS, ...pluginConfigTokens],
})
export class ZctrlPluginHostModule implements OnModuleInit {
  constructor(@Inject(PLUGIN_EVENT_BUS) private readonly bus: PluginEventBus) {}

  onModuleInit(): void {
    setZctrlPluginEventBus(this.bus);
  }
}
