import { describe, expect, it } from 'vitest';

import { deviceSagaLock, pluginSagaLock, scanSagaLock } from '../../common/redis/redis-keys';
import { LOCKLESS_SAGAS } from '../bullmq.types';
import { resolveLockKey } from '../saga-lock';

const LOCKLESS_SAGA = 'device_health_check';
const LOCKING_SAGA = 'provision';

describe('resolveLockKey', () => {
  it('LOCKLESS_SAGA is a real member of LOCKLESS_SAGAS', () => {
    expect(LOCKLESS_SAGAS.has(LOCKLESS_SAGA)).toBe(true);
    expect(LOCKLESS_SAGAS.has(LOCKING_SAGA)).toBe(false);
  });

  it('returns null for a lockless saga regardless of payload', () => {
    expect(resolveLockKey(LOCKLESS_SAGA, { device_id: 'dev-1' })).toBeNull();
  });

  it('locks on device_id for a non-lockless saga', () => {
    expect(resolveLockKey(LOCKING_SAGA, { device_id: 'dev-1' })).toBe(deviceSagaLock('dev-1'));
  });

  it('coerces a numeric device_id via String() before keying', () => {
    expect(resolveLockKey(LOCKING_SAGA, { device_id: 99 })).toBe(deviceSagaLock(String(99)));
  });

  it('falls through to subnet when device_id is absent', () => {
    expect(resolveLockKey(LOCKING_SAGA, { subnet: '10.0.0.0/24' })).toBe(scanSagaLock('10.0.0.0/24'));
  });

  it('returns null when neither device_id nor subnet is present', () => {
    expect(resolveLockKey(LOCKING_SAGA, {})).toBeNull();
  });

  it.each([
    ['zero', 0],
    ['empty string', ''],
    ['false', false],
    ['null', null],
    ['empty array', []],
    ['empty object', {}],
  ])('does not lock on device_id when it is %s (falls through to subnet)', (_label, deviceId) => {
    expect(resolveLockKey(LOCKING_SAGA, { device_id: deviceId, subnet: '10.0.0.0/24' })).toBe(
      scanSagaLock('10.0.0.0/24'),
    );
  });

  it.each([
    ['zero', 0],
    ['empty string', ''],
    ['false', false],
    ['null', null],
    ['empty array', []],
    ['empty object', {}],
  ])('returns null when device_id is %s and no subnet is present', (_label, deviceId) => {
    expect(resolveLockKey(LOCKING_SAGA, { device_id: deviceId })).toBeNull();
  });

  describe('plugin sagas', () => {
    const PLUGIN_SAGA = 'plugin:ufm:ib_partition_apply';

    it('locks on plugin:<id>:<lock_key> when a plugin saga carries lock_key', () => {
      expect(resolveLockKey(PLUGIN_SAGA, { lock_key: 'zone-1' })).toBe('plugin:ufm:zone-1');
      expect(pluginSagaLock('ufm', 'zone-1')).toBe('plugin:ufm:zone-1');
    });

    it('prefers lock_key over device_id and subnet on a plugin saga', () => {
      expect(resolveLockKey(PLUGIN_SAGA, { lock_key: 'zone-1', device_id: 'dev-1', subnet: '10.0.0.0/24' })).toBe(
        'plugin:ufm:zone-1',
      );
    });

    it('keys two plugins with the same lock_key apart', () => {
      expect(resolveLockKey('plugin:other:audit', { lock_key: 'zone-1' })).not.toBe(
        resolveLockKey(PLUGIN_SAGA, { lock_key: 'zone-1' }),
      );
    });

    it.each([
      ['absent', {}],
      ['empty', { lock_key: '' }],
      ['non-string', { lock_key: 42 }],
    ])('takes no lock when lock_key is %s, even with a device_id or subnet', (_label, payload) => {
      expect(resolveLockKey(PLUGIN_SAGA, payload)).toBeNull();
      expect(resolveLockKey(PLUGIN_SAGA, { ...payload, device_id: 'dev-1' })).toBeNull();
      expect(resolveLockKey(PLUGIN_SAGA, { ...payload, subnet: '10.0.0.0/24' })).toBeNull();
    });

    it.each(['provision', 'network_scan', 'plugin:UFM:x', 'pluginufm:x'])(
      'ignores lock_key on the non-plugin saga %s',
      (sagaName) => {
        expect(resolveLockKey(sagaName, { lock_key: 'zone-1', device_id: 'dev-1' })).toBe(deviceSagaLock('dev-1'));
        expect(resolveLockKey(sagaName, { lock_key: 'zone-1', subnet: '10.0.0.0/24' })).toBe(
          scanSagaLock('10.0.0.0/24'),
        );
      },
    );
  });
});
