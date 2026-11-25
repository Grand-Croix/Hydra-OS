import { Module } from '@nestjs/common';
import { DeviceTokensModule } from 'src/device-tokens/device-tokens.module';
import { LifecycleModule } from 'src/lifecycle/lifecycle.module';
import { PrismaModule } from 'src/prisma/prisma.module';
import { JobLogWriterModule } from 'src/zctrl/job-logs/job-log-writer.module';
import { ZctrlModule } from 'src/zctrl/zctrl.module';
import { PhoneHomeController } from './phone-home/phone-home.controller';
import { PhoneHomeGuard } from './phone-home/phone-home.guard';
import { PhoneHomeRepository } from './phone-home/phone-home.repository';
import { PhoneHomeService } from './phone-home/phone-home.service';

@Module({
  imports: [ZctrlModule, DeviceTokensModule, JobLogWriterModule, LifecycleModule, PrismaModule],
  controllers: [PhoneHomeController],
  providers: [PhoneHomeService, PhoneHomeRepository, PhoneHomeGuard],
  exports: [PhoneHomeService],
})
export class BmcModule {}
