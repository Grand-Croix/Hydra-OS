import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/prisma';
import { TagModule } from 'src/tags/tag.module';
import { RackBrushController } from './rack-brush.controller';
import { RackBrushService } from './rack-brush.service';

@Module({
  imports: [PrismaModule, TagModule],
  controllers: [RackBrushController],
  providers: [RackBrushService],
  exports: [RackBrushService],
})
export class RackBrushModule {}
