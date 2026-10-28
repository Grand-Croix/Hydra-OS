import { Module } from '@nestjs/common';
import { PrismaModule } from 'src/prisma';
import { TagModule } from 'src/tags/tag.module';
import { PduController } from './pdu.controller';
import { PduService } from './pdu.service';

@Module({
  imports: [PrismaModule, TagModule],
  controllers: [PduController],
  providers: [PduService],
  exports: [PduService],
})
export class PduModule {}
