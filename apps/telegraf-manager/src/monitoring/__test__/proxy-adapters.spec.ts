import { describe, expect, it } from 'vitest';

import { BridgeProxyClient, type ProxyResponse, type ProxyTransport } from '../../bridge/bridge-proxy.client';
import { ProxyChassisStatusReader, ProxyRedfishProbeClient } from '../proxy-adapters';

interface Call {
  path: string;
  payload: unknown;
  signal?: AbortSignal;
}

function recording(): { calls: Call[]; transport: ProxyTransport } {
  const calls: Call[] = [];
  const transport: ProxyTransport = async (path, payload, signal) => {
    calls.push({ path, payload, signal });
    const res: ProxyResponse = path.includes('ipmi')
      ? { status: 200, json: { result: 'success', response: 'Chassis Power is on' } }
      : { status: 200, json: { ok: true } };
    return res;
  };
  return { calls, transport };
}

// Walks the given statuses across successive calls, repeating the last one once exhausted.
function statusTransport(statuses: number[]): ProxyTransport {
  let i = 0;
  return async () => {
    const status = statuses[Math.min(i++, statuses.length - 1)];
    return { status, json: status === 200 ? { ok: true } : { error: 'denied' } };
  };
}

describe('ProxyRedfishProbeClient', () => {
  it('keys the proxy call off jobId and ignores bmcIp/username/password', async () => {
    const { calls, transport } = recording();
    const probe = new ProxyRedfishProbeClient(new BridgeProxyClient(transport));

    const body = await probe.get('ignored-bmc-ip', '/redfish/v1/Chassis/1', {
      username: 'ignored',
      password: 'ignored',
      jobId: 'dev-7',
    });

    expect(body).toEqual({ ok: true });
    expect(calls[0]).toEqual({
      path: '/api/monitoring/redfish/metrics',
      payload: { device_id: 'dev-7', endpoint: '/redfish/v1/Chassis/1', method: 'GET', job_id: 'dev-7' },
    });
  });

  it('forwards the abort signal to the proxy transport', async () => {
    const { calls, transport } = recording();
    const probe = new ProxyRedfishProbeClient(new BridgeProxyClient(transport));
    const controller = new AbortController();

    await probe.get('ip', '/redfish/v1/', {
      username: 'u',
      password: 'p',
      jobId: 'dev-7',
      signal: controller.signal,
    });

    expect(calls[0].signal).toBe(controller.signal);
  });

  it('leaves authRejected false on a successful probe', async () => {
    const probe = new ProxyRedfishProbeClient(new BridgeProxyClient(recording().transport));
    probe.resetAuth();
    await probe.get('ip', '/redfish/v1/', { username: 'u', password: 'p', jobId: 'dev-7' });
    expect(probe.authRejected).toBe(false);
  });

  // bmc_auth_ok is derived from this flag; if it never trips, a credential rotation failure is
  // indistinguishable from a healthy BMC on the manager path.
  it.each([401, 403])('trips authRejected when the bridge relays a %i', async (status) => {
    const probe = new ProxyRedfishProbeClient(new BridgeProxyClient(statusTransport([status])));

    const body = await probe.get('ip', '/redfish/v1/', { username: 'u', password: 'p', jobId: 'dev-7' });

    expect(probe.authRejected).toBe(true);
    expect(body).toBeNull();
  });

  it('stays tripped over later successful calls until resetAuth', async () => {
    const probe = new ProxyRedfishProbeClient(new BridgeProxyClient(statusTransport([401, 200])));
    const opts = { username: 'u', password: 'p', jobId: 'dev-7' };

    await probe.get('ip', '/redfish/v1/', opts);
    await probe.get('ip', '/redfish/v1/Chassis/1', opts);

    expect(probe.authRejected).toBe(true);
    probe.resetAuth();
    expect(probe.authRejected).toBe(false);
  });
});

describe('ProxyChassisStatusReader', () => {
  it('runs chassis status by device_id via the ipmi proxy', async () => {
    const { calls, transport } = recording();
    const reader = new ProxyChassisStatusReader(new BridgeProxyClient(transport));

    const out = await reader.read('dev-9');

    expect(out).toBe('Chassis Power is on');
    expect(calls[0]).toEqual({
      path: '/api/monitoring/ipmi/metrics',
      payload: { device_id: 'dev-9', command: ['chassis', 'status'], job_id: 'dev-9' },
    });
  });
});
