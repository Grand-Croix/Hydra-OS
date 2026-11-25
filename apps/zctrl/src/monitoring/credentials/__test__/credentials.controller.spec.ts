import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../common/device-credential-resolver.service.js', async () => {
  const actual = await vi.importActual<typeof import('../../common/device-credential-resolver.service.js')>(
    '../../common/device-credential-resolver.service.js',
  );
  return {
    ...actual,
    getDeviceCredentialResolver: vi.fn(),
  };
});

import { BRIDGE_CREDENTIALS_TOKEN_HEADER } from '@repo/monitoring-common';
import {
  resetDeviceSecretSourceForTests,
  setDeviceSecretSource,
} from '../../../composition/device-secret-source-holder.js';
import { resetTelegrafCacheForTests, setTelegrafCache } from '../../../composition/telegraf-cache-holder.js';
import { StaticBmcCredentialsLookup } from '../../common/bmc-credentials-lookup.service.js';
import { DeviceCredentialResolver, getDeviceCredentialResolver } from '../../common/device-credential-resolver.service.js';
import { MonitoringCredentialsController } from '../credentials.controller.js';

interface RecordedReply {
  status: number | null;
  body: unknown;
}

function recordingReply(): { reply: any; recorded: RecordedReply } {
  const recorded: RecordedReply = { status: null, body: null };
  const reply: any = {
    status(code: number) {
      recorded.status = code;
      return reply;
    },
    async send(payload: unknown) {
      recorded.body = payload;
      return reply;
    },
  };
  return { reply, recorded };
}

function credsRequest(
  remoteAddress: string,
  headers: Record<string, string> = { [BRIDGE_CREDENTIALS_TOKEN_HEADER]: 'tok' },
): any {
  return { headers, socket: { remoteAddress } };
}

function buildController(): MonitoringCredentialsController {
  return new MonitoringCredentialsController();
}

describe('routes/monitoring/bmc/credentials', () => {
  let resolver: DeviceCredentialResolver;

  afterEach(() => {
    delete process.env.BRIDGE_CREDENTIALS_TOKEN;
  });

  beforeEach(() => {
    process.env.BRIDGE_CREDENTIALS_TOKEN = 'tok';
    resolver = new DeviceCredentialResolver(
      new StaticBmcCredentialsLookup({ 'dev-1': { bmcIp: '10.0.0.5', username: 'admin', password: 'pw' } }),
    );
    vi.mocked(getDeviceCredentialResolver).mockReturnValue(resolver);
  });

  it('returns the resolved creds to a loopback caller', async () => {
    const { reply, recorded } = recordingReply();
    await buildController().bmcCredentials({ device_id: 'dev-1' }, credsRequest('127.0.0.1'), reply);
    expect(recorded.status).toBe(200);
    expect(recorded.body).toEqual({ bmc_ip: '10.0.0.5', username: 'admin', password: 'pw' });
  });

  it('drops the cached creds before resolving when refresh is set', async () => {
    const invalidate = vi.spyOn(resolver, 'invalidate');
    const resolve = vi.spyOn(resolver, 'resolve');
    const { reply } = recordingReply();
    await buildController().bmcCredentials({ device_id: 'dev-1', refresh: true }, credsRequest('::1'), reply);
    expect(invalidate).toHaveBeenCalledWith('dev-1');
    expect(invalidate.mock.invocationCallOrder[0]).toBeLessThan(resolve.mock.invocationCallOrder[0]);
  });

  it('accepts the ipv4-mapped loopback form some listeners report', async () => {
    const { reply, recorded } = recordingReply();
    await buildController().bmcCredentials({ device_id: 'dev-1' }, credsRequest('::ffff:127.0.0.1'), reply);
    expect(recorded.status).toBe(200);
  });

  it('refuses every caller on a zone controller with no token configured', async () => {
    delete process.env.BRIDGE_CREDENTIALS_TOKEN;
    const { reply, recorded } = recordingReply();
    await buildController().bmcCredentials({ device_id: 'dev-1' }, credsRequest('127.0.0.1'), reply);
    expect(recorded.status).toBe(403);
  });

  it.each([
    ['a remote socket', credsRequest('10.1.2.3')],
    [
      'a request forwarded by nginx',
      credsRequest('127.0.0.1', { 'x-forwarded-for': '10.1.2.3', [BRIDGE_CREDENTIALS_TOKEN_HEADER]: 'tok' }),
    ],
    // a proxy location that drops x-forwarded-for arrives from loopback with no header; only the token tells it apart
    ['a loopback proxy hop without the token', credsRequest('127.0.0.1', {})],
    ['a wrong token', credsRequest('127.0.0.1', { [BRIDGE_CREDENTIALS_TOKEN_HEADER]: 'nope' })],
  ])('refuses %s without touching the resolver', async (_label, req) => {
    const resolve = vi.spyOn(resolver, 'resolve');
    const { reply, recorded } = recordingReply();
    await buildController().bmcCredentials({ device_id: 'dev-1' }, req, reply);
    expect(recorded.status).toBe(403);
    expect(resolve).not.toHaveBeenCalled();
  });

  it('returns 404 when the device has no sealed creds', async () => {
    const { reply, recorded } = recordingReply();
    await buildController().bmcCredentials({ device_id: 'dev-2' }, credsRequest('127.0.0.1'), reply);
    expect(recorded.status).toBe(404);
  });

  it('returns 400 without a device_id', async () => {
    const { reply, recorded } = recordingReply();
    await buildController().bmcCredentials({}, credsRequest('127.0.0.1'), reply);
    expect(recorded.status).toBe(400);
  });
});

describe('routes/monitoring/snmp/credentials', () => {
  const getSnmpV3Secret = vi.fn();
  const getZoneSnmpDefault = vi.fn();
  let telemetry: Record<string, unknown> | null = null;

  afterEach(() => {
    delete process.env.BRIDGE_CREDENTIALS_TOKEN;
    resetTelegrafCacheForTests();
  });

  beforeEach(() => {
    process.env.BRIDGE_CREDENTIALS_TOKEN = 'tok';
    getSnmpV3Secret.mockReset();
    resetDeviceSecretSourceForTests();
    getZoneSnmpDefault.mockReset().mockResolvedValue(null);
    telemetry = null;
    setDeviceSecretSource({ getBmcSecret: vi.fn(), getSnmpV3Secret, getSnmpV2cCommunity: vi.fn(), getZoneSnmpDefault });
    setTelegrafCache({
      secretHget: async () => null,
      get: async () => (telemetry === null ? null : JSON.stringify(telemetry)),
      set: async () => 'OK',
      scan: async () => [],
    });
  });

  it('serves the zone default passphrases for a device without its own secret, matching the parameters the publisher pushed', async () => {
    telemetry = { snmp_own_secret: false, snmp_default_purpose: 'SNMP_PDU' };
    getZoneSnmpDefault.mockResolvedValue({
      version: '3',
      v3: { user: 'u', authProtocol: 'SHA256', authPass: 'zone-ap', privProtocol: 'AES128', privPass: 'zone-pp' },
    });
    const { reply, recorded } = recordingReply();

    await buildController().snmpCredentials({ device_id: 'pdu-1' }, credsRequest('127.0.0.1'), reply);

    expect(recorded.body).toEqual({ auth_pass: 'zone-ap', priv_pass: 'zone-pp' });
    expect(getSnmpV3Secret).not.toHaveBeenCalled();
  });

  it('returns only the passphrases, since the rest already reaches the manager in the target snapshot', async () => {
    getSnmpV3Secret.mockResolvedValue({
      user: 'u',
      authProtocol: 'SHA256',
      authPass: 'ap',
      privProtocol: 'AES128',
      privPass: 'pp',
    });
    const { reply, recorded } = recordingReply();
    await buildController().snmpCredentials({ device_id: 'pdu-1' }, credsRequest('127.0.0.1'), reply);
    expect(recorded.status).toBe(200);
    expect(recorded.body).toEqual({ auth_pass: 'ap', priv_pass: 'pp' });
  });

  it('reports a null priv_pass for an authNoPriv secret', async () => {
    getSnmpV3Secret.mockResolvedValue({ user: 'u', authProtocol: 'SHA', authPass: 'ap' });
    const { reply, recorded } = recordingReply();
    await buildController().snmpCredentials({ device_id: 'pdu-1' }, credsRequest('::1'), reply);
    expect(recorded.body).toEqual({ auth_pass: 'ap', priv_pass: null });
  });

  it.each([
    ['a remote socket', credsRequest('10.1.2.3')],
    ['a request forwarded by nginx', credsRequest('127.0.0.1', { 'x-forwarded-for': '10.1.2.3' })],
    ['a loopback proxy hop without the token', credsRequest('127.0.0.1', {})],
  ])('refuses %s without opening the secret', async (_label, req) => {
    const { reply, recorded } = recordingReply();
    await buildController().snmpCredentials({ device_id: 'pdu-1' }, req, reply);
    expect(recorded.status).toBe(403);
    expect(getSnmpV3Secret).not.toHaveBeenCalled();
  });

  it('returns 404 when the PDU has no SNMP v3 secret', async () => {
    getSnmpV3Secret.mockResolvedValue(null);
    const { reply, recorded } = recordingReply();
    await buildController().snmpCredentials({ device_id: 'pdu-2' }, credsRequest('127.0.0.1'), reply);
    expect(recorded.status).toBe(404);
  });

  it.each([
    ['no device_id', {}],
    ['an empty device_id', { device_id: '' }],
  ])('returns 400 for %s without opening a secret', async (_label, body) => {
    const { reply, recorded } = recordingReply();
    await buildController().snmpCredentials(body, credsRequest('127.0.0.1'), reply);
    expect(recorded.status).toBe(400);
    expect(getSnmpV3Secret).not.toHaveBeenCalled();
  });
});
