import { describe, expect, it } from 'vitest';

import { BridgeProxyClient, type ProxyResponse, type ProxyTransport } from '../bridge-proxy.client';

interface Call {
  path: string;
  payload: unknown;
}

function recordingTransport(responder: (path: string) => ProxyResponse): { transport: ProxyTransport; calls: Call[] } {
  const calls: Call[] = [];
  const transport: ProxyTransport = async (path, payload) => {
    calls.push({ path, payload });
    return responder(path);
  };
  return { transport, calls };
}

describe('BridgeProxyClient.redfishGet', () => {
  it('posts device_id + endpoint and returns the Redfish body', async () => {
    const { transport, calls } = recordingTransport(() => ({
      status: 200,
      json: { '@odata.id': '/redfish/v1/Chassis/1', Temperature: 42 },
    }));
    const client = new BridgeProxyClient(transport);

    const { body, authRejected } = await client.redfishGet('dev-1', '/redfish/v1/Chassis/1', 'job-9');

    expect(body).toEqual({ '@odata.id': '/redfish/v1/Chassis/1', Temperature: 42 });
    expect(authRejected).toBe(false);
    expect(calls).toEqual([
      {
        path: '/api/monitoring/redfish/metrics',
        payload: { device_id: 'dev-1', endpoint: '/redfish/v1/Chassis/1', method: 'GET', job_id: 'job-9' },
      },
    ]);
  });

  it('defaults job_id to device_id', async () => {
    const { transport, calls } = recordingTransport(() => ({ status: 200, json: { ok: true } }));
    await new BridgeProxyClient(transport).redfishGet('dev-1', '/redfish/v1/');
    expect(calls[0].payload).toMatchObject({ device_id: 'dev-1', job_id: 'dev-1' });
  });

  it('returns null on a non-2xx status', async () => {
    const { transport } = recordingTransport(() => ({ status: 502, json: { message: 'bad gateway' } }));
    expect((await new BridgeProxyClient(transport).redfishGet('dev-1', '/redfish/v1/')).body).toBeNull();
  });

  // The bridge relays the BMC's status after its own credential-refresh retry, so 401/403 here is a
  // confirmed rejection — the only signal the manager has that bmc_auth_ok should drop to 0.
  it.each([401, 403])('reports authRejected on a relayed %i', async (status) => {
    const { transport } = recordingTransport(() => ({ status, json: { error: 'denied' } }));
    const res = await new BridgeProxyClient(transport).redfishGet('dev-1', '/redfish/v1/');
    expect(res).toEqual({ body: null, authRejected: true });
  });

  it('does not report authRejected for a non-auth failure', async () => {
    const { transport } = recordingTransport(() => ({ status: 500, json: { error: 'boom' } }));
    expect((await new BridgeProxyClient(transport).redfishGet('dev-1', '/redfish/v1/')).authRejected).toBe(false);
  });

  it('returns null on an empty body', async () => {
    const { transport } = recordingTransport(() => ({ status: 200, json: {} }));
    expect((await new BridgeProxyClient(transport).redfishGet('dev-1', '/redfish/v1/')).body).toBeNull();
  });

  it('returns null on an error-shaped body', async () => {
    const { transport } = recordingTransport(() => ({ status: 200, json: { error: 'unauthorized' } }));
    expect((await new BridgeProxyClient(transport).redfishGet('dev-1', '/redfish/v1/')).body).toBeNull();
  });

  it('returns null when the transport throws', async () => {
    const transport: ProxyTransport = async () => {
      throw new Error('ECONNREFUSED');
    };
    expect((await new BridgeProxyClient(transport).redfishGet('dev-1', '/redfish/v1/')).body).toBeNull();
  });
});

describe('BridgeProxyClient.ipmiCommand', () => {
  it('posts device_id + command and returns the response on success', async () => {
    const { transport, calls } = recordingTransport(() => ({
      status: 200,
      json: { result: 'success', response: 'Chassis Power is on' },
    }));
    const client = new BridgeProxyClient(transport);

    const out = await client.ipmiCommand('dev-2', ['chassis', 'status'], 'job-3');

    expect(out).toBe('Chassis Power is on');
    expect(calls[0]).toEqual({
      path: '/api/monitoring/ipmi/metrics',
      payload: { device_id: 'dev-2', command: ['chassis', 'status'], job_id: 'job-3' },
    });
  });

  it('returns null on a failure result', async () => {
    const { transport } = recordingTransport(() => ({
      status: 200,
      json: { result: 'failure', response: 'timeout' },
    }));
    expect(await new BridgeProxyClient(transport).ipmiCommand('dev-2', ['chassis', 'status'])).toBeNull();
  });

  it('returns null on a malformed response', async () => {
    const { transport } = recordingTransport(() => ({ status: 200, json: { unexpected: true } }));
    expect(await new BridgeProxyClient(transport).ipmiCommand('dev-2', ['chassis', 'status'])).toBeNull();
  });
});
