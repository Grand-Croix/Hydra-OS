import { Module } from '@nestjs/common';
import { BrokkrBridgeModule } from 'src/brokkr-bridge/brokkr-bridge.module';
import { DhcpConfigModule } from 'src/brokkr-bridge/dhcp/dhcp-config.module';
import { DeviceSecretModule } from 'src/device-secret/device-secret.module';
import { JobsModule } from 'src/jobs/jobs.module';
import { LoggerModule } from 'src/logger/logger.module';
import { PrismaModule } from 'src/prisma/prisma.module';
import { CommissioningDiagnosticsService } from './commissioning-diagnostics.service';
import { CommissioningController } from './commissioning.controller';
import { CommissioningService } from './commissioning.service';
import { DiscoveryPendingReader } from './discovery-pending.reader';

@Module({
  imports: [PrismaModule, LoggerModule.forRoot(), BrokkrBridgeModule, DeviceSecretModule, JobsModule, DhcpConfigModule],
  controllers: [CommissioningController],
  providers: [CommissioningService, CommissioningDiagnosticsService, DiscoveryPendingReader],
  exports: [CommissioningService],
})
export class CommissioningModule {}
