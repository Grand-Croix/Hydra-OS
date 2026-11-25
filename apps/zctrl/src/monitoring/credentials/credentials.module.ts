import { Module } from '@nestjs/common';

import { MonitoringCredentialsController } from './credentials.controller.js';

@Module({
  controllers: [MonitoringCredentialsController],
})
export class MonitoringCredentialsModule {}
