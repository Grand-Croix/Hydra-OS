import { Module } from '@nestjs/common';
import { CascadeDeleteAudit } from './cascade-delete-audit.service';

@Module({
  providers: [CascadeDeleteAudit],
  exports: [CascadeDeleteAudit],
})
export class CascadeDeleteModule {}
