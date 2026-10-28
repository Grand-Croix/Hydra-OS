import { PLUGIN_BRIDGE_RESULTS, PLUGIN_BRIDGE_SAGAS } from '@hydrahost/plugin-sdk';
import { type DynamicModule, Module } from '@nestjs/common';
import { BrokkrBridgeModule } from '../brokkr-bridge.module';
import { BridgeQueueService } from '../queue/bridge-queue.service';
import { HostPluginBridgeResults, HostPluginBridgeSagas } from './host-plugin-bridge-sagas';
import { PluginBridgeResultRouter } from './plugin-bridge-result-router';
import { PluginBridgeResultRouterModule } from './plugin-bridge-result-router.module';

@Module({})
export class PluginBridgeSagasHostModule {
  // Bound to the trusted manifest id, never plugin-asserted, so a plugin can only enqueue and hear its own sagas.
  static scopedFor(pluginId: string): DynamicModule {
    const ScopedBridgeSagasModule = class {};
    Object.defineProperty(ScopedBridgeSagasModule, 'name', { value: `ScopedBridgeSagasModule(${pluginId})` });
    return {
      module: ScopedBridgeSagasModule,
      imports: [BrokkrBridgeModule, PluginBridgeResultRouterModule],
      providers: [
        {
          provide: PLUGIN_BRIDGE_SAGAS,
          useFactory: (queue: BridgeQueueService) => new HostPluginBridgeSagas(queue, pluginId),
          inject: [BridgeQueueService],
        },
        {
          provide: PLUGIN_BRIDGE_RESULTS,
          useFactory: (router: PluginBridgeResultRouter) => new HostPluginBridgeResults(router, pluginId),
          inject: [PluginBridgeResultRouter],
        },
      ],
      exports: [PLUGIN_BRIDGE_SAGAS, PLUGIN_BRIDGE_RESULTS],
    };
  }
}
