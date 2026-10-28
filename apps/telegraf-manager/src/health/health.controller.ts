import { Controller, Get } from '@nestjs/common';

import { TELEGRAF_MANAGER_VERSION } from '../config/telegraf-manager.config';

@Controller()
export class HealthController {
  @Get('api/health')
  health(): { status: string; service: string; version: string } {
    return { status: 'OK', service: 'telegraf-manager', version: TELEGRAF_MANAGER_VERSION };
  }
}
