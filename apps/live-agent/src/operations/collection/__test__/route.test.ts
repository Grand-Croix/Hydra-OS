import { operations } from '@repo/bridge-agent-protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const exec = vi.hoisted(() => ({ run: vi.fn() }));

vi.mock('../../../exec', () => exec);

import { clearOperationsForTests, getHandler, type HandlerContext } from '../../../dispatch/registry';
import { registerRouteCollector } from '../route';

const CTX: HandlerContext = {
  work_id: 'test',
  signal: new AbortController().signal,
  reportProgress: () => {},
  emit: async () => {},
  resultDelivered: Promise.resolve(),
};

const ROUTE_N_WITH_REJECT = [
  'Kernel IP routing table',
  'Destination     Gateway         Genmask         Flags Metric Ref    Use Iface',
  '0.0.0.0         172.17.0.1      0.0.0.0         UG    0      0        0 eth0',
  '172.17.0.0      0.0.0.0         255.255.0.0     U     0      0        0 eth0',
  '192.168.105.0   -               255.255.255.0   !     0      -        0 -',
].join('\n');

async function collect() {
  const reg = getHandler('collection.route');
  if (!reg) throw new Error('collection.route not registered');
  return reg.handler({}, CTX);
}

describe('collection.route', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    clearOperationsForTests();
    registerRouteCollector();
    exec.run.mockResolvedValue({ stdout: ROUTE_N_WITH_REJECT, stderr: '', exit_code: 0, duration_ms: 0 });
  });

  it('reports a REJECT route with integer metric, ref and use when route -n prints "-"', async () => {
    const parsed = operations['collection.route'].output.parse(await collect());

    expect(parsed.route.find((r) => r.destination === '192.168.105.0')).toEqual({
      destination: '192.168.105.0',
      gateway: '-',
      genmask: '255.255.255.0',
      flags: '!',
      flags_pretty: ['REJECT'],
      metric: 0,
      ref: 0,
      use: 0,
      iface: '-',
    });
  });

  it('keeps the default route flags and expands them to labels', async () => {
    const parsed = operations['collection.route'].output.parse(await collect());

    expect(parsed.route.find((r) => r.destination === '0.0.0.0')).toMatchObject({
      flags: 'UG',
      flags_pretty: ['UP', 'GATEWAY'],
      gateway: '172.17.0.1',
      iface: 'eth0',
    });
  });
});
