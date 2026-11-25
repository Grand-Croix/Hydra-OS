import { SECRET_RESPONSE } from '@hydrahost/plugin-sdk/nest';
import { describe, expect, it } from 'vitest';
import { DeviceSecretController } from '../device-secret.controller';

const mark = (handler: keyof DeviceSecretController): unknown =>
  Reflect.getMetadata(SECRET_RESPONSE, DeviceSecretController.prototype[handler]);

describe('DeviceSecretController', () => {
  it('marks the reveal status route as a secret response', () => {
    expect(mark('getDeviceSecretRevealStatus')).toBe(true);
  });

  it('marks no other route', () => {
    const others: (keyof DeviceSecretController)[] = [
      'listDeviceSecretVersions',
      'listDeviceSecretAuditEvents',
      'writeDeviceSecret',
      'writeZoneSnmpCredentials',
      'requestDeviceSecretReveal',
    ];
    for (const handler of others) {
      expect(mark(handler)).toBeUndefined();
    }
  });
});
