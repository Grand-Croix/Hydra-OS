import { PLUGIN_ZONE_CONTROLLER_RESULTS, PLUGIN_ZONE_CONTROLLER_SAGAS } from '@hydrahost/plugin-sdk';
import { type DynamicModule, Module } from '@nestjs/common';
import { ZctrlQueueService } from '../queue/zctrl-queue.service';
import { ZctrlModule } from '../zctrl.module';
import { HostPluginZctrlResults, HostPluginZctrlSagas } from './host-plugin-zctrl-sagas';
import { PluginZctrlResultRouter } from './plugin-zctrl-result-router';
import { PluginZctrlResultRouterModule } from './plugin-zctrl-result-router.module';

@Module({})
export class PluginZctrlSagasHostModule {
  // Bound to the trusted manifest id, never plugin-asserted, so a plugin can only enqueue and hear its own sagas.
  static scopedFor(pluginId: string): DynamicModule {
    const ScopedZctrlSagasModule = class {};
    Object.defineProperty(ScopedZctrlSagasModule, 'name', { value: `ScopedZctrlSagasModule(${pluginId})` });
    return {
      module: ScopedZctrlSagasModule,
      imports: [ZctrlModule, PluginZctrlResultRouterModule],
      providers: [
        {
          provide: PLUGIN_ZONE_CONTROLLER_SAGAS,
          useFactory: (queue: ZctrlQueueService) => new HostPluginZctrlSagas(queue, pluginId),
          inject: [ZctrlQueueService],
        },
        {
          provide: PLUGIN_ZONE_CONTROLLER_RESULTS,
          useFactory: (router: PluginZctrlResultRouter) => new HostPluginZctrlResults(router, pluginId),
          inject: [PluginZctrlResultRouter],
        },
      ],
      exports: [PLUGIN_ZONE_CONTROLLER_SAGAS, PLUGIN_ZONE_CONTROLLER_RESULTS],
    };
  }
}
