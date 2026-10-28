import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/prisma';
import { TagModule } from 'src/tags/tag.module';
import { PatchPanelController } from './patch-panel.controller';
import { PatchPanelService } from './patch-panel.service';

@Module({
  imports: [PrismaModule, TagModule],
  controllers: [PatchPanelController],
  providers: [PatchPanelService],
  exports: [PatchPanelService],
})
export class PatchPanelModule {}
