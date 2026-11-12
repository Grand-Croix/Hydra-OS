import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../oob/redfish-proxy.service.js', async () => {
  const actual = await vi.importActual<typeof import('../../../oob/redfish-proxy.service.js')>(
    '../../../oob/redfish-proxy.service.js',
  );
  return {
    ...actual,
    createRedfishProxyService: vi.fn(),
  };
});

vi.mock('../../common/device-credential-resolver.service.js', async () => {
  const actual = await vi.importActual<typeof import('../../common/device-credential-resolver.service.js')>(
    '../../common/device-credential-resolver.service.js',
  );
  return {
    ...actual,
    resolveMetricsTarget: vi.fn(),
    getDeviceCredentialResolver: vi.fn(),
  };
});

import { BRIDGE_CREDENTIALS_TOKEN_HEADER } from '@repo/monitoring-common';
import { JobIdService } from '../../../common/job-id.service.js';
import {
  resetDeviceSecretSourceForTests,
  setDeviceSecretSource,
} from '../../../composition/device-secret-source-holder.js';
import { createRedfishProxyService, RedfishError } from '../../../oob/redfish-proxy.service.js';
import { StaticBmcCredentialsLookup } from '../../common/bmc-credentials-lookup.service.js';
import {
  DeviceCredentialResolver,
  getDeviceCredentialResolver,
  resolveMetricsTarget,
} from '../../common/device-credential-resolver.service.js';
import { MonitoringRedfishController } from '../redfish.controller.js';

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

function makeRequest(): any {
  return { headers: {}, ip: '127.0.0.1' };
}

function credsRequest(
  remoteAddress: string,
  headers: Record<string, string> = { [BRIDGE_CREDENTIALS_TOKEN_HEADER]: 'tok' },
): any {
  return { headers, socket: { remoteAddress } };
}

function buildController(): MonitoringRedfishController {
  return new MonitoringRedfishController(new JobIdService());
}

function explicitCredsResolved(bmc = '10.0.0.1', user = 'admin', pw = 'secret') {
  return { ip: bmc, username: user, password: pw, usedResolver: false };
}

function makeProxy(returnValue: { status: number; content: Buffer; headers: Record<string, string> }): any {
  return {
    performRedfishOperation: vi.fn(async () => returnValue),
  };
}

describe('routes/monitoring/redfish — request validation', () => {
  beforeEach(() => {
    vi.mocked(createRedfishProxyService).mockReset();
    vi.mocked(resolveMetricsTarget).mockReset();
  });

  it('accepts a well-formed GET request and returns the parsed Redfish payload', async () => {
    vi.mocked(resolveMetricsTarget).mockResolvedValue(explicitCredsResolved());
    const proxy = makeProxy({
      status: 200,
      content: Buffer.from(JSON.stringify({ PowerConsumedWatts: 350 }), 'utf8'),
      headers: { 'Content-Type': 'application/json' },
    });
    vi.mocked(createRedfishProxyService).mockReturnValue(proxy);

    const controller = buildController();
    const { reply, recorded } = recordingReply();
    await controller.redfishMetrics(
      {
        bmc_ip: '10.0.0.1',
        endpoint: '/redfish/v1/Chassis/System.Embedded.1/Power',
        method: 'GET',
        username: 'admin',
        password: 'secret',
      },
      makeRequest(),
      reply,
    );

    expect(recorded.status).toBe(200);
    const body = recorded.body as Record<string, unknown>;
    expect(body).toHaveProperty('PowerConsumedWatts', 350);
  });

  it('returns 400 when username is missing (no device_id fallback)', async () => {
    const controller = buildController();
    const { reply, recorded } = recordingReply();
    await controller.redfishMetrics(
      {
        bmc_ip: '10.0.0.1',
        endpoint: '/redfish/v1/Chassis/System.Embedded.1/Power',
        method: 'GET',
        password: 'secret',
      },
      makeRequest(),
      reply,
    );
    expect(recorded.status).toBe(400);
    expect((recorded.body as Record<string, unknown>)['error']).toBeDefined();
  });

  it('returns 400 when password is missing (no device_id fallback)', async () => {
    const controller = buildController();
    const { reply, recorded } = recordingReply();
    await controller.redfishMetrics(
      {
        bmc_ip: '10.0.0.1',
        endpoint: '/redfish/v1/Chassis/System.Embedded.1/Power',
        method: 'GET',
        username: 'admin',
      },
      makeRequest(),
      reply,
    );
    expect(recorded.status).toBe(400);
    expect((recorded.body as Record<string, unknown>)['error']).toBeDefined();
  });
});

describe('routes/monitoring/redfish — SSRF constraints', () => {
  it('rejects endpoints that do not start with /redfish/v1/', async () => {
    const controller = buildController();
    const { reply, recorded } = recordingReply();
    await controller.redfishMetrics(
      {
        bmc_ip: '10.0.0.1',
        endpoint: '/etc/passwd',
        method: 'GET',
        username: 'admin',
        password: 'secret',
      },
      makeRequest(),
      reply,
    );
    expect(recorded.status).toBe(400);
    const body = recorded.body as Record<string, unknown>;
    const err = String(body['error']).toLowerCase();
    expect(err.includes('endpoint') || err.includes('pattern') || err.includes('regex')).toBe(true);
  });

  it('rejects relative paths', async () => {
    const controller = buildController();
    const { reply, recorded } = recordingReply();
    await controller.redfishMetrics(
      {
        bmc_ip: '10.0.0.1',
        endpoint: 'redfish/v1/Chassis',
        method: 'GET',
        username: 'admin',
        password: 'secret',
      },
      makeRequest(),
      reply,
    );
    expect(recorded.status).toBe(400);
  });

  it('rejects the DELETE method by schema', async () => {
    const controller = buildController();
    const { reply, recorded } = recordingReply();
    await controller.redfishMetrics(
      {
        bmc_ip: '10.0.0.1',
        endpoint: '/redfish/v1/Chassis/System.Embedded.1/Power',
        method: 'DELETE',
        username: 'admin',
        password: 'secret',
      },
      makeRequest(),
      reply,
    );
    expect(recorded.status).toBe(400);
    const body = recorded.body as Record<string, unknown>;
    expect(String(body['error']).toLowerCase()).toContain('method');
  });

  it('rejects the PATCH method by schema', async () => {
    const controller = buildController();
    const { reply, recorded } = recordingReply();
    await controller.redfishMetrics(
      {
        bmc_ip: '10.0.0.1',
        endpoint: '/redfish/v1/Chassis/System.Embedded.1/Power',
        method: 'PATCH',
        username: 'admin',
        password: 'secret',
      },
      makeRequest(),
      reply,
    );
    expect(recorded.status).toBe(400);
  });

  it('rejects the POST method by schema (only GET is allowed for metrics)', async () => {
    const controller = buildController();
    const { reply, recorded } = recordingReply();
    await controller.redfishMetrics(
      {
        bmc_ip: '10.0.0.1',
        endpoint: '/redfish/v1/Actions/ComputerSystem.Reset',
        method: 'POST',
        username: 'admin',
        password: 'secret',
      },
      makeRequest(),
      reply,
    );
    expect(recorded.status).toBe(400);
  });
});

describe('routes/monitoring/redfish — error handling', () => {
  beforeEach(() => {
    vi.mocked(createRedfishProxyService).mockReset();
    vi.mocked(resolveMetricsTarget).mockReset();
  });

  it('returns 400 when the redfish-proxy service raises RedfishError', async () => {
    vi.mocked(resolveMetricsTarget).mockResolvedValue(explicitCredsResolved());
    const proxy = {
      performRedfishOperation: vi.fn(async () => {
        throw new RedfishError('Connection refused');
      }),
    };
    vi.mocked(createRedfishProxyService).mockReturnValue(proxy as never);

    const controller = buildController();
    const { reply, recorded } = recordingReply();
    await controller.redfishMetrics(
      {
        bmc_ip: '10.0.0.1',
        endpoint: '/redfish/v1/Chassis/System.Embedded.1/Power',
        method: 'GET',
        username: 'admin',
        password: 'secret',
      },
      makeRequest(),
      reply,
    );

    expect(recorded.status).toBe(400);
    expect(String((recorded.body as Record<string, unknown>)['error'])).toContain('Connection refused');
  });

  it('returns 500 with the Internal server error envelope on unexpected exceptions', async () => {
    vi.mocked(resolveMetricsTarget).mockResolvedValue(explicitCredsResolved());
    const proxy = {
      performRedfishOperation: vi.fn(async () => {
        throw new RangeError('boom');
      }),
    };
    vi.mocked(createRedfishProxyService).mockReturnValue(proxy as never);

    const controller = buildController();
    const { reply, recorded } = recordingReply();
    await controller.redfishMetrics(
      {
        bmc_ip: '10.0.0.1',
        endpoint: '/redfish/v1/Chassis/System.Embedded.1/Power',
        method: 'GET',
        username: 'admin',
        password: 'secret',
      },
      makeRequest(),
      reply,
    );

    expect(recorded.status).toBe(500);
    expect(String((recorded.body as Record<string, unknown>)['error'])).toContain('Internal server error');
  });

  it('returns 400 when no JSON body is provided', async () => {
    const controller = buildController();
    const { reply, recorded } = recordingReply();
    await controller.redfishMetrics(undefined, makeRequest(), reply);
    expect(recorded.status).toBe(400);
  });
});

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

  it('refuses every caller on a bridge with no token configured', async () => {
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

  afterEach(() => {
    delete process.env.BRIDGE_CREDENTIALS_TOKEN;
  });

  beforeEach(() => {
    process.env.BRIDGE_CREDENTIALS_TOKEN = 'tok';
    getSnmpV3Secret.mockReset();
    resetDeviceSecretSourceForTests();
    setDeviceSecretSource({ getBmcSecret: vi.fn(), getSnmpV3Secret, getSnmpV2cCommunity: vi.fn() });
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
