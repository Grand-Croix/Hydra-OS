import { describe, expect, it } from 'vitest';
import { isScannedConfigKey, ZONE_CONFIG_GENERATION_KEY, zoneConfigGenerationKey } from './zone-config-generation';

describe('zone config generation', () => {
  it('builds the prefixed counter key', () => {
    expect(ZONE_CONFIG_GENERATION_KEY).toBe('config:gen');
    expect(zoneConfigGenerationKey('z1')).toBe('z1:config:gen');
  });

  it.each(['prefix:p1:config:dhcp', 'prefix:p1:config:dns', 'prefix:p1:config:vrrp', 'dhcp:lease-revoke:10.0.0.5'])(
    'treats %s as scanned',
    (key) => {
      expect(isScannedConfigKey(key)).toBe(true);
    },
  );

  it.each([
    'config:dhcp',
    'config:dns',
    'config:dns-records',
    'config:telegraf',
    'config:gen',
    'dhcp:lease:10.0.0.5',
    'device:d1:device_record',
    'prefix:p1:config:dhcp:extra',
    'prefix:a:b:config:dhcp',
    'x:prefix:p1:config:dhcp',
  ])('treats %s as not scanned', (key) => {
    expect(isScannedConfigKey(key)).toBe(false);
  });
});
