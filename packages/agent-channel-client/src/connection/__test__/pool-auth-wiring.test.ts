import type { GrpcTransportOptions } from '@connectrpc/connect-node';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from '../../config';
import { bearerTokenInterceptor } from '../auth-interceptor';
import { createTransportPool } from '../pool';

const { createGrpcTransportMock } = vi.hoisted(() => ({
  createGrpcTransportMock: vi.fn((_opts: unknown) => ({}) as never),
}));

vi.mock('@connectrpc/connect-node', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@connectrpc/connect-node')>();
  return { ...actual, createGrpcTransport: createGrpcTransportMock };
});

vi.mock('../auth-interceptor', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../auth-interceptor')>();
  return { ...actual, bearerTokenInterceptor: vi.fn(actual.bearerTokenInterceptor) };
});

function makeConfig(): AgentConfig {
  return {
    device_id: 'test-device',
    zone_id: '00000000-0000-4000-8000-000000000001',
    role: 'device',
    insecure: false,
    bridges: [{ address: 'bridge-a.example:443' }],
    auth: { token: 'test-token' },
    tls: { ca_bundle_path: undefined, reject_unauthorized: true },
    agent: {
      heartbeat_interval_ms: 30_000,
      heartbeat_timeout_ms: 90_000,
      reconnect_backoff_initial_ms: 1_000,
      reconnect_backoff_max_ms: 60_000,
      work_timeout_default_ms: 300_000,
      max_concurrent_dispatches: 96,
      token_renew_interval_ms: 3_600_000,
      log_level: 'info',
      collection_snapshot_path: '/tmp/brokkr-test-snapshots',
    },
    telemetry: { traces_enabled: false },
  };
}

// Guards the integration wiring: deleting the bearerTokenInterceptor line in
// pool.ts must fail here, not only in the interceptor's own unit tests.
describe('TransportPool auth wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('threads the bearer-token interceptor (built with config.auth.token) into every new transport', () => {
    const pool = createTransportPool(makeConfig());

    pool.getClient('https://bridge-a.example:443');

    expect(bearerTokenInterceptor).toHaveBeenCalledWith('test-token');
    const builtInterceptor = vi.mocked(bearerTokenInterceptor).mock.results[0]?.value;
    expect(createGrpcTransportMock).toHaveBeenCalledTimes(1);
    const opts = createGrpcTransportMock.mock.calls[0]?.[0] as unknown as GrpcTransportOptions;
    expect(opts.baseUrl).toBe('https://bridge-a.example:443');
    expect(opts.interceptors?.[0]).toBe(builtInterceptor);
  });

  it('keeps the bearer-token interceptor first when the factory supplies its own interceptors', () => {
    const extraInterceptor = vi.fn();
    const pool = createTransportPool(makeConfig(), (baseUrl) => ({
      baseUrl,
      interceptors: [extraInterceptor as never],
    }));

    pool.getClient('https://bridge-b.example:443');

    const builtInterceptor = vi.mocked(bearerTokenInterceptor).mock.results[0]?.value;
    const opts = createGrpcTransportMock.mock.calls[0]?.[0] as unknown as GrpcTransportOptions;
    expect(opts.interceptors).toEqual([builtInterceptor, extraInterceptor]);
  });
});
