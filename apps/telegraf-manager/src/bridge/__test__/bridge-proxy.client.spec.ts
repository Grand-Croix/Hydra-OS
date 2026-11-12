import { createServer } from 'node:http';

import { Logger } from '@nestjs/common';
import { BRIDGE_CREDENTIALS_TOKEN_HEADER } from '@repo/monitoring-common';
import { describe, expect, it, vi } from 'vitest';

import { BridgeProxyClient, type ProxyResponse, type ProxyTransport, undiciTransport } from '../bridge-proxy.client';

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

describe('BridgeProxyClient.bmcCredentials', () => {
  it('posts device_id + refresh and maps the creds', async () => {
    const { transport, calls } = recordingTransport(() => ({
      status: 200,
      json: { bmc_ip: '10.0.0.5', username: 'admin', password: 'pw' },
    }));

    const creds = await new BridgeProxyClient(transport).bmcCredentials('dev-1', true);

    expect(creds).toEqual({ bmcIp: '10.0.0.5', username: 'admin', password: 'pw' });
    expect(calls).toEqual([
      { path: '/api/monitoring/bmc/credentials', payload: { device_id: 'dev-1', refresh: true } },
    ]);
  });

  it.each([
    ['a 404', { status: 404, json: { error: 'no BMC credentials' } }],
    ['a refused caller', { status: 403, json: { error: 'loopback only' } }],
    ['an empty password', { status: 200, json: { bmc_ip: '10.0.0.5', username: 'admin', password: '' } }],
  ])('returns null on %s', async (_label, response) => {
    const { transport } = recordingTransport(() => response);
    expect(await new BridgeProxyClient(transport).bmcCredentials('dev-1', false)).toBeNull();
  });

  it('warns once when the bridge predates the credentials route, but not on a device without creds', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const missingRoute = {
      status: 404,
      json: { message: 'Cannot POST /api/monitoring/bmc/credentials', statusCode: 404 },
    };
    const noCreds = { status: 404, json: { error: 'no BMC credentials for device_id dev-1' } };

    await new BridgeProxyClient(recordingTransport(() => noCreds).transport).bmcCredentials('dev-1', false);
    expect(warn).not.toHaveBeenCalled();

    const client = new BridgeProxyClient(recordingTransport(() => missingRoute).transport);
    expect(await client.bmcCredentials('dev-1', false)).toBeNull();
    await client.bmcCredentials('dev-2', false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('upgrade');
    warn.mockRestore();
  });

  it('returns null when the transport throws', async () => {
    const transport: ProxyTransport = async () => {
      throw new Error('ECONNREFUSED');
    };
    expect(await new BridgeProxyClient(transport).bmcCredentials('dev-1', false)).toBeNull();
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

describe('undiciTransport', () => {
  it('sends the shared credentials token the bridge requires on its credential routes', async () => {
    let seen: string | string[] | undefined;
    const server = createServer((req, res) => {
      seen = req.headers[BRIDGE_CREDENTIALS_TOKEN_HEADER];
      res.setHeader('content-type', 'application/json');
      res.end('{}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;

    await undiciTransport(`http://127.0.0.1:${port}`, 'tok')('/api/monitoring/bmc/credentials', {});
    server.close();

    expect(seen).toBe('tok');
  });
});
