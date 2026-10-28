import { CronExpression } from '@nestjs/schedule';

export const DEVICE_DATA_RECONCILE_QUEUE = 'device-data-reconcile';
export const DEVICE_DATA_RECONCILE_JOB = 'device-data-reconcile-sweep';
export const DEVICE_DATA_RECONCILE_SCHEDULE = CronExpression.EVERY_MINUTE;

export const DEVICE_DATA_RECONCILE_INTERVAL_MS = 60 * 1000;

export const DEVICE_DATA_RECONCILE_LOOKBACK_MS = 15 * 60 * 1000;

export const DEVICE_DATA_FULL_PURGE_INTERVAL_MS = 60 * 60 * 1000;

export const DEVICE_DATA_SYNC_CHUNK_SIZE = 500;

export const DEVICE_DATA_SWEEP_PAGE_SIZE = 1000;

// Every hub-published per-device atom family anchors the orphan sweep; a device the old event-path teardown half-withdrew may only have netplan or secret atoms left.
export const DEVICE_ATOM_SCAN_PATTERNS = [
  '*:device:*:device_record',
  '*:device:*:pointers',
  '*:device:*:config:netplan:*',
  '*:device:*:secrets:*',
] as const;

export const DEVICE_ATOM_SCAN_COUNT = 1000;
