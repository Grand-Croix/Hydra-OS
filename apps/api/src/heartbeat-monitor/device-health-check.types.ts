import type { ConfigService } from '@nestjs/config';
import { CronExpression } from '@nestjs/schedule';

export const DEVICE_HEALTH_CHECK_QUEUE = 'device-health-check';
export const DEVICE_HEALTH_CHECK_JOB = 'device-health-check.sweep';
export const DEVICE_HEALTH_CHECK_SCHEDULE = CronExpression.EVERY_5_MINUTES;
export const DEVICE_HEALTH_CHECK_INTERVAL_MS = 5 * 60 * 1000;

export function deviceHealthCheckEnabled(configService: ConfigService): boolean {
  // Opt-in: every 5 minutes this enqueues a BMC probe per eligible host.
  return configService.get('DEVICE_HEALTH_CHECK_ENABLED') === 'true';
}
