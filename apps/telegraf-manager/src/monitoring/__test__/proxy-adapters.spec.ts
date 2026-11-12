import { describe, expect, it } from 'vitest';

import { BridgeProxyClient, type ProxyResponse, type ProxyTransport } from '../../bridge/bridge-proxy.client';
import { ProxyIpmiReader } from '../proxy-adapters';

interface Call {
  path: string;
  payload: unknown;
  signal?: AbortSignal;
}

function recording(): { calls: Call[]; transport: ProxyTransport } {
  const calls: Call[] = [];
  const transport: ProxyTransport = async (path, payload, signal) => {
    calls.push({ path, payload, signal });
    const res: ProxyResponse = { status: 200, json: { result: 'success', response: 'Chassis Power is on' } };
    return res;
  };
  return { calls, transport };
}

describe('ProxyIpmiReader', () => {
  it('runs the requested command by device_id via the ipmi proxy', async () => {
    const { calls, transport } = recording();
    const reader = new ProxyIpmiReader(new BridgeProxyClient(transport));

    const out = await reader.read('dev-9', ['chassis', 'status']);

    expect(out).toBe('Chassis Power is on');
    expect(calls[0]).toEqual({
      path: '/api/monitoring/ipmi/metrics',
      payload: { device_id: 'dev-9', command: ['chassis', 'status'], job_id: 'dev-9' },
    });
  });
});
