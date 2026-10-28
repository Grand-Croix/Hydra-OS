import { Module } from '@nestjs/common';
import { TagAssignmentRepository } from '@repo/tags';
import { PrismaModule } from 'src/prisma';
import { PrismaClient } from 'src/prisma/prisma.client';
import { TagController } from './tag.controller';
import { TagService } from './tag.service';

@Module({
  imports: [PrismaModule],
  controllers: [TagController],
  providers: [
    TagService,
    {
      provide: TagAssignmentRepository,
      useFactory: (prisma: PrismaClient) => new TagAssignmentRepository(prisma),
      inject: [PrismaClient],
    },
  ],
  exports: [TagAssignmentRepository],
})
export class TagModule {}
