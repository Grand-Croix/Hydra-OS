import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/prisma';
import { TagModule } from 'src/tags/tag.module';
import { CduController } from './cdu.controller';
import { CduService } from './cdu.service';

@Module({
  imports: [PrismaModule, TagModule],
  controllers: [CduController],
  providers: [CduService],
  exports: [CduService],
})
export class CduModule {}
