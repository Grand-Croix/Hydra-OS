import type { ConfigService } from '@nestjs/config';
import { CronExpression } from '@nestjs/schedule';

export const HEARTBEAT_MONITOR_QUEUE = 'heartbeat-monitor';
export const HEARTBEAT_MONITOR_JOB = 'heartbeat-monitor.sweep';
export const HEARTBEAT_MONITOR_SCHEDULE = CronExpression.EVERY_MINUTE;
export const HEARTBEAT_MONITOR_INTERVAL_MS = 60 * 1000;
export const HEARTBEAT_OBSERVATION_GAP_MS = 3 * HEARTBEAT_MONITOR_INTERVAL_MS;

export function heartbeatMonitorEnabled(configService: ConfigService): boolean {
  return configService.get('HEARTBEAT_MONITOR_ENABLED') !== 'false';
}
