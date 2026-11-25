import { beforeEach, describe, expect, it, vi } from 'vitest';

import { bmcCredentials } from '../../../common/bmc.types';
import type * as loggerModule from '../../../logger/logger.service';
import type { ActiveDevicesCache } from '../active-devices.service';
import {
  AtomBmcCredentialsLookup,
  resolveDeviceSnmpCredentials,
  StaticBmcCredentialsLookup,
  type DeviceSecretSource,
  type OpenedBmcSecret,
} from '../bmc-credentials-lookup.service';

const { logDebugMock } = vi.hoisted(() => ({ logDebugMock: vi.fn(async () => {}) }));

vi.mock('../../../logger/logger.service', async (importOriginal) => {
  const actual = await importOriginal<typeof loggerModule>();
  return { ...actual, logDebug: logDebugMock };
});

beforeEach(() => {
  logDebugMock.mockClear();
});

interface DeviceDataMap {
  [deviceId: string]: Record<string, unknown>;
}

function fakeDataCache(deviceData: DeviceDataMap = {}): ActiveDevicesCache {
  return {
    scan: vi.fn(async () => []),
    get: vi.fn(async (key: string) => {
      const id = key.split(':')[1];
      const blob = deviceData[id];
      return blob === undefined ? null : JSON.stringify(blob);
    }),
  };
}

function fakeSecretSource(secrets: { [deviceId: string]: OpenedBmcSecret | null }): DeviceSecretSource {
  return {
    getBmcSecret: vi.fn(async (deviceId: string) => secrets[deviceId] ?? null),
    getSnmpV3Secret: vi.fn(async () => null),
    getSnmpV2cCommunity: vi.fn(async () => null),
    getZoneSnmpDefault: vi.fn(async () => null),
  };
}

function deviceDataWithBmc(ip: string) {
  return { bmc_ip: ip };
}

describe('StaticBmcCredentialsLookup', () => {
  it('returns creds for known device', async () => {
    const creds = bmcCredentials('10.0.0.1', 'USERID', 'secret');
    const lookup = new StaticBmcCredentialsLookup({ '42': creds });
    expect(await lookup.get('42')).toEqual(creds);
  });

  it('returns null for unknown device', async () => {
    const lookup = new StaticBmcCredentialsLookup({});
    expect(await lookup.get('nope')).toBeNull();
  });

  it('table is defensively copied (Map mutation does not leak)', async () => {
    const creds = bmcCredentials('10.0.0.1', 'u', 'p');
    const source = new Map<string, ReturnType<typeof bmcCredentials>>([['42', creds]]);
    const lookup = new StaticBmcCredentialsLookup(source);
    source.clear();
    expect(await lookup.get('42')).toEqual(creds);
  });

  it('getIp returns the table IP or null', async () => {
    const lookup = new StaticBmcCredentialsLookup({ '42': bmcCredentials('10.0.0.1', 'u', 'p') });
    expect(await lookup.getIp('42')).toBe('10.0.0.1');
    expect(await lookup.getIp('nope')).toBeNull();
  });
});

describe('AtomBmcCredentialsLookup', () => {
  it('requests the BMC/USER secret for the device', async () => {
    const source = fakeSecretSource({ '42': { username: 'USERID', password: 'secret' } });
    const lookup = new AtomBmcCredentialsLookup(
      source,
      fakeDataCache({ '42': deviceDataWithBmc('10.0.0.1') }),
      'job-1',
    );
    await lookup.get('42');
    expect(source.getBmcSecret).toHaveBeenCalledWith('42', 'BMC', 'USER', { jobId: 'job-1' });
  });

  it('passes its secret timeout to the source, so the telegraf lookup can wait less than a saga does', async () => {
    const source = fakeSecretSource({ '42': null });
    const lookup = new AtomBmcCredentialsLookup(source, fakeDataCache({}), 'job-1', { secretTimeoutS: 10 });
    await lookup.get('42');
    expect(source.getBmcSecret).toHaveBeenCalledWith('42', 'BMC', 'USER', { jobId: 'job-1', timeoutS: 10 });
  });

  it('throws on a failed secret or telemetry read when asked to, so a caller that drops on null keeps the device', async () => {
    const failingSecret = fakeSecretSource({});
    vi.mocked(failingSecret.getBmcSecret).mockRejectedValue(new Error('redis connection reset'));
    const onSecret = new AtomBmcCredentialsLookup(failingSecret, fakeDataCache({}), '', { onReadError: 'throw' });
    await expect(onSecret.get('42')).rejects.toThrow('redis connection reset');
    expect(failingSecret.getBmcSecret).toHaveBeenCalledWith('42', 'BMC', 'USER', {
      jobId: '',
      onUnanswered: 'throw',
    });

    const dataCache = fakeDataCache({});
    vi.mocked(dataCache.get).mockRejectedValue(new Error('redis down'));
    const onTelemetry = new AtomBmcCredentialsLookup(
      fakeSecretSource({ '42': { username: 'USERID', password: 'secret' } }),
      dataCache,
      '',
      { onReadError: 'throw' },
    );
    await expect(onTelemetry.get('42')).rejects.toThrow('redis down');
  });

  it('returns creds when secret and bmc_ip both present', async () => {
    const source = fakeSecretSource({ '42': { username: 'USERID', password: 'secret' } });
    const lookup = new AtomBmcCredentialsLookup(source, fakeDataCache({ '42': deviceDataWithBmc('10.0.0.1') }));
    expect(await lookup.get('42')).toEqual(bmcCredentials('10.0.0.1', 'USERID', 'secret'));
  });

  it('null secret (atom never rendered) returns null', async () => {
    const source = fakeSecretSource({ '42': null });
    const lookup = new AtomBmcCredentialsLookup(source, fakeDataCache({ '42': deviceDataWithBmc('10.0.0.1') }));
    expect(await lookup.get('42')).toBeNull();
  });

  it('empty-string username returns null', async () => {
    const source = fakeSecretSource({ '42': { username: '', password: 'secret' } });
    const lookup = new AtomBmcCredentialsLookup(source, fakeDataCache({ '42': deviceDataWithBmc('10.0.0.1') }));
    expect(await lookup.get('42')).toBeNull();
  });

  it('empty-string password returns null', async () => {
    const source = fakeSecretSource({ '42': { username: 'USERID', password: '' } });
    const lookup = new AtomBmcCredentialsLookup(source, fakeDataCache({ '42': deviceDataWithBmc('10.0.0.1') }));
    expect(await lookup.get('42')).toBeNull();
  });

  it('missing device data returns null', async () => {
    const source = fakeSecretSource({ '42': { username: 'USERID', password: 'secret' } });
    const lookup = new AtomBmcCredentialsLookup(source, fakeDataCache({}));
    expect(await lookup.get('42')).toBeNull();
  });

  it('device data without mgmt interface returns null', async () => {
    const source = fakeSecretSource({ '42': { username: 'USERID', password: 'secret' } });
    const lookup = new AtomBmcCredentialsLookup(source, fakeDataCache({ '42': { private_ip: '10.0.0.1' } }));
    expect(await lookup.get('42')).toBeNull();
  });

  it('does not fetch device data when the secret is missing', async () => {
    const source = fakeSecretSource({ '42': null });
    const dataCache = fakeDataCache({ '42': deviceDataWithBmc('10.0.0.1') });
    const lookup = new AtomBmcCredentialsLookup(source, dataCache);
    expect(await lookup.get('42')).toBeNull();
    expect(dataCache.get).not.toHaveBeenCalled();
  });

  it('returns null when the secret source throws so one device cannot abort the telegraf writer tick', async () => {
    const source: DeviceSecretSource = {
      getSnmpV3Secret: vi.fn(async () => null),
      getSnmpV2cCommunity: vi.fn(async () => null),
      getZoneSnmpDefault: vi.fn(async () => null),
      getBmcSecret: vi.fn(async () => {
        throw new Error('redis connection reset');
      }),
    };
    const dataCache = fakeDataCache({ '42': deviceDataWithBmc('10.0.0.1') });
    const lookup = new AtomBmcCredentialsLookup(source, dataCache, 'job-1');
    expect(await lookup.get('42')).toBeNull();
    expect(logDebugMock).toHaveBeenCalledTimes(1);
    expect(logDebugMock).toHaveBeenCalledWith(expect.stringContaining('42'), { jobId: 'job-1' });
    expect(logDebugMock).toHaveBeenCalledWith(expect.stringContaining('redis connection reset'), { jobId: 'job-1' });
    expect(dataCache.get).not.toHaveBeenCalled();
  });

  it('still throws when the secret source holder was never bound because that is a wiring bug', async () => {
    const lookup = new AtomBmcCredentialsLookup(
      (): DeviceSecretSource => {
        throw new Error('device secret source holder not populated');
      },
      fakeDataCache({ '42': deviceDataWithBmc('10.0.0.1') }),
    );
    await expect(lookup.get('42')).rejects.toThrow('device secret source holder not populated');
  });

  it('getIp resolves the mgmt IP without touching the secret source (PDU/CDU have no sealed secret)', async () => {
    const source = fakeSecretSource({});
    const lookup = new AtomBmcCredentialsLookup(source, fakeDataCache({ 'pdu-1': deviceDataWithBmc('10.4.0.2') }));
    expect(await lookup.getIp('pdu-1')).toBe('10.4.0.2');
    expect(source.getBmcSecret).not.toHaveBeenCalled();
  });

  it('getIp returns null when the device data or mgmt IP is missing', async () => {
    const lookup = new AtomBmcCredentialsLookup(fakeSecretSource({}), fakeDataCache({}));
    expect(await lookup.getIp('ghost')).toBeNull();
  });
});

describe('resolveDeviceSnmpCredentials', () => {
  const V3 = { user: 'brokkr', authProtocol: 'SHA256' as const, authPass: 'auth-pass' };
  const ZONE_DEFAULT = { version: '2c' as const, community: 'zone-comm' };

  function source(own: { v3?: typeof V3; community?: string } = {}) {
    return {
      getBmcSecret: vi.fn(),
      getSnmpV3Secret: vi.fn(async () => own.v3 ?? null),
      getSnmpV2cCommunity: vi.fn(async () => own.community ?? null),
      getZoneSnmpDefault: vi.fn(async () => ZONE_DEFAULT),
    };
  }

  it('reads the zone default for a device flagged as having no SNMP secret of its own, without asking for one', async () => {
    const secrets = source({ v3: V3 });

    await expect(
      resolveDeviceSnmpCredentials(
        secrets,
        'pdu-1',
        { snmp_own_secret: false, snmp_default_purpose: 'SNMP_PDU' },
        { jobId: 'job-1', timeoutS: 10 },
      ),
    ).resolves.toEqual(ZONE_DEFAULT);
    expect(secrets.getZoneSnmpDefault).toHaveBeenCalledWith('SNMP_PDU', { jobId: 'job-1', timeoutS: 10 });
    expect(secrets.getSnmpV3Secret).not.toHaveBeenCalled();
  });

  it("reads the device's own secret when flagged, v3 before v2c, and never the zone default", async () => {
    const telemetry = { snmp_own_secret: true, snmp_default_purpose: 'SNMP_SWITCH' };

    const v3 = source({ v3: V3, community: 'stale-comm' });
    await expect(resolveDeviceSnmpCredentials(v3, 'sw-1', telemetry)).resolves.toEqual({ version: '3', v3: V3 });
    expect(v3.getSnmpV2cCommunity).not.toHaveBeenCalled();

    const v2c = source({ community: 'own-comm' });
    await expect(resolveDeviceSnmpCredentials(v2c, 'sw-1', telemetry)).resolves.toEqual({
      version: '2c',
      community: 'own-comm',
    });
    expect(v2c.getZoneSnmpDefault).not.toHaveBeenCalled();
  });

  it("asks for the device's own secret when its telemetry atom carries no SNMP source", async () => {
    const secrets = source({ community: 'own-comm' });

    await expect(resolveDeviceSnmpCredentials(secrets, 'sw-1', { role: 'network-switch' })).resolves.toEqual({
      version: '2c',
      community: 'own-comm',
    });
    await expect(resolveDeviceSnmpCredentials(source(), 'sw-1', null)).resolves.toBeNull();
  });

  it('lets a failed read throw, so the caller retries instead of treating the device as having none', async () => {
    const secrets = source();
    secrets.getZoneSnmpDefault.mockRejectedValue(new Error('redis down'));

    await expect(
      resolveDeviceSnmpCredentials(secrets, 'pdu-1', { snmp_own_secret: false, snmp_default_purpose: 'SNMP_PDU' }),
    ).rejects.toThrow('redis down');
  });
});
