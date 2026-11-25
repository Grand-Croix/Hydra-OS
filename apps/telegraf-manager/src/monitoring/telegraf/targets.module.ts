import { Module } from '@nestjs/common';

import { TargetRegistry } from './target-registry';
import { TargetsController } from './targets.controller';
import { TelegrafConfigCheck } from './telegraf-config-check';

@Module({
  controllers: [TargetsController],
  providers: [TargetRegistry, TelegrafConfigCheck],
  exports: [TargetRegistry],
})
export class TargetsModule {}
