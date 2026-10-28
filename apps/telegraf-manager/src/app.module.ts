import { Module } from '@nestjs/common';

import { HealthModule } from './health/health.module';
import { DeviceSensorsModule } from './monitoring/device-sensors/device-sensors.module';
import { TargetsModule } from './monitoring/telegraf/targets.module';
import { TelegrafWriterModule } from './monitoring/telegraf/telegraf-writer.module';

@Module({
  imports: [HealthModule, DeviceSensorsModule, TargetsModule, TelegrafWriterModule],
})
export class AppModule {}
