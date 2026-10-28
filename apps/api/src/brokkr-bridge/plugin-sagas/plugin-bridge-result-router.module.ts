import { Module } from '@nestjs/common';
import { PluginBridgeResultRouter } from './plugin-bridge-result-router';

@Module({
  providers: [PluginBridgeResultRouter],
  exports: [PluginBridgeResultRouter],
})
export class PluginBridgeResultRouterModule {}
