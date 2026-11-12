import { Module } from '@nestjs/common';
import { DeviceRecordModule } from 'src/brokkr-bridge/device-record/device-record.module';
import { DhcpConfigModule } from 'src/brokkr-bridge/dhcp/dhcp-config.module';
import { DnsConfigModule } from 'src/brokkr-bridge/dns/dns-config.module';
import { DnsRecordsModule } from 'src/brokkr-bridge/dns/dns-records.module';
import { TelegrafConfigModule } from 'src/brokkr-bridge/telegraf/telegraf-config.module';
import { ContextModule } from 'src/common/context/context.module';
import { IpamModule } from 'src/ipam/ipam.module';
import { LoggerModule } from 'src/logger/logger.module';
import { PrismaModule } from 'src/prisma/prisma.module';
import { RegionsModule } from 'src/regions/regions.module';
import { DhcpLeasesController } from './dhcp-leases.controller';
import { DhcpLeasesService } from './dhcp-leases.service';
import { DnsConfigController } from './dns-config.controller';
import { DnsConfigService } from './dns-config.service';
import { ServiceTuningController } from './service-tuning.controller';
import { ServiceTuningService } from './service-tuning.service';
import { TelemetrySettingsController } from './telemetry-settings.controller';
import { TelemetrySettingsService } from './telemetry-settings.service';
import { ZoneLiveOsController } from './zone-live-os.controller';
import { ZoneLiveOsService } from './zone-live-os.service';
import { ZoneRedisAclService } from './zone-redis-acl.service';
import { ZonesController } from './zones.controller';
import { ZonesService } from './zones.service';

@Module({
  imports: [
    PrismaModule,
    ContextModule,
    LoggerModule.forRoot(),
    RegionsModule,
    IpamModule,
    DhcpConfigModule,
    DnsConfigModule,
    DnsRecordsModule,
    DeviceRecordModule,
    TelegrafConfigModule,
  ],
  controllers: [
    ZonesController,
    DnsConfigController,
    DhcpLeasesController,
    ServiceTuningController,
    TelemetrySettingsController,
    ZoneLiveOsController,
  ],
  providers: [
    ZonesService,
    ZoneRedisAclService,
    DnsConfigService,
    DhcpLeasesService,
    ServiceTuningService,
    TelemetrySettingsService,
    ZoneLiveOsService,
  ],
  exports: [ZonesService, ZoneRedisAclService],
})
export class ZonesModule {}
