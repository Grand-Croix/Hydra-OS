// Proves updateNickname sanitizes, then trims, and stores a cleared nickname as null.
// Runs the real record method against a test registry with device:update granted.
import { ActiveRecordRegistry } from '@repo/active-record';
import { beforeEach, describe, expect, it } from 'vitest';
import { BaremetalRecord } from '../baremetal.record';

describe('BaremetalRecord.updateNickname', () => {
  beforeEach(() => {
    ActiveRecordRegistry.configureForTest({}, () => ({
      organizationId: 'sup-1',
      permissions: new Set(['device:update']),
    }));
  });

  it.each([
    ['', null],
    ['   ', null],
    ['  rack-a1  ', 'rack-a1'],
    ['  </>  ', null],
  ])('stores %j as %j', (nickname, expected) => {
    const record = BaremetalRecord.build({ id: 'device-1', supplierId: 'sup-1', nickname: 'old' });
    record.updateNickname(nickname);
    expect(record.data.nickname).toBe(expected);
  });
});
