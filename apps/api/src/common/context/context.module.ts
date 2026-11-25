import { Global, Module } from '@nestjs/common';
import { ActiveRecordContextProvider } from 'src/common/context/active-record-context.provider';
import { ContextService } from 'src/common/context/context.service';
import { resolveStaffHost, STAFF_HOST, type StaffHost } from 'src/common/staff-host';

@Global()
@Module({
  providers: [
    ContextService,
    ActiveRecordContextProvider,
    { provide: STAFF_HOST, useFactory: (): StaffHost | null => resolveStaffHost(process.env) },
  ],
  exports: [ContextService, ActiveRecordContextProvider, STAFF_HOST],
})
export class ContextModule {}
