import { Module } from '@nestjs/common';
import { PluginZctrlResultRouter } from './plugin-zctrl-result-router';

@Module({
  providers: [PluginZctrlResultRouter],
  exports: [PluginZctrlResultRouter],
})
export class PluginZctrlResultRouterModule {}
