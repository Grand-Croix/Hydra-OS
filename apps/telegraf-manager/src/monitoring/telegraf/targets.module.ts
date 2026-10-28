import { Module } from '@nestjs/common';

import { TargetRegistry } from './target-registry';
import { TargetsController } from './targets.controller';

@Module({
  controllers: [TargetsController],
  providers: [TargetRegistry],
  exports: [TargetRegistry],
})
export class TargetsModule {}
