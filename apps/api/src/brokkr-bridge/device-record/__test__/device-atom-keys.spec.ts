import { describe, expect, it } from 'vitest';

import { deviceTelemetry } from 'src/common/redis/redis-keys';

import { DEVICE_ATOM_SCAN_PATTERNS } from '../device-data-reconcile.types';
import { ownedAtomKeysFor } from '../device-record-publisher.service';

const DEVICE_ID = '11111111-2222-4333-8444-555555555555';

function matchesPattern(pattern: string, key: string): boolean {
  const source = pattern
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${source}$`).test(key);
}

describe('DEVICE_ATOM_SCAN_PATTERNS', () => {
  it('covers every owned device atom except the telemetry atom the event path already clears', () => {
    const uncovered = ownedAtomKeysFor(DEVICE_ID).filter(
      (key) => !DEVICE_ATOM_SCAN_PATTERNS.some((pattern) => matchesPattern(pattern, `zone:${key}`)),
    );
    expect(uncovered).toEqual([deviceTelemetry(DEVICE_ID)]);
  });
});
