import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/prisma';
import { TagModule } from 'src/tags/tag.module';
import { RouterController } from './router.controller';
import { RouterService } from './router.service';

@Module({
  imports: [PrismaModule, TagModule],
  controllers: [RouterController],
  providers: [RouterService],
  exports: [RouterService],
})
export class RouterModule {}
