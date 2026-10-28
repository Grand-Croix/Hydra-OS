import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/prisma';
import { TagModule } from 'src/tags/tag.module';
import { SwitchController } from './switch.controller';
import { SwitchService } from './switch.service';

@Module({
  imports: [PrismaModule, TagModule],
  controllers: [SwitchController],
  providers: [SwitchService],
  exports: [SwitchService],
})
export class SwitchModule {}
