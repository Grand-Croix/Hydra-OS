import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Http2SessionManager, type GrpcTransportOptions } from '@connectrpc/connect-node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from '../../config';
import { bearerTokenInterceptor } from '../auth-interceptor';
import { CredentialHolder } from '../credential';
import { createTransportPool } from '../pool';
import { closeServerEndedStreams } from '../server-ended-streams';

const { createGrpcTransportMock, sessionManagerCtor } = vi.hoisted(() => ({
  createGrpcTransportMock: vi.fn((_opts: unknown) => ({}) as never),
  sessionManagerCtor: vi.fn(),
}));

vi.mock('@connectrpc/connect-node', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@connectrpc/connect-node')>();
  class SpiedHttp2SessionManager extends actual.Http2SessionManager {
    constructor(...args: ConstructorParameters<typeof actual.Http2SessionManager>) {
      super(...args);
      sessionManagerCtor(this, ...args);
    }
  }
  return { ...actual, createGrpcTransport: createGrpcTransportMock, Http2SessionManager: SpiedHttp2SessionManager };
});

vi.mock('../auth-interceptor', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../auth-interceptor')>();
  return { ...actual, bearerTokenInterceptor: vi.fn(actual.bearerTokenInterceptor) };
});

vi.mock('../server-ended-streams', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../server-ended-streams')>();
  return { ...actual, closeServerEndedStreams: vi.fn(actual.closeServerEndedStreams) };
});

function makeConfig(): AgentConfig {
  return {
    device_id: 'test-device',
    zone_id: '00000000-0000-4000-8000-000000000001',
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
      keepalive_interval_ms: 15_000,
      keepalive_timeout_ms: 5_000,
      keepalive_without_calls: true,
      rpc_deadline_ms: 10_000,
      log_level: 'info',
      collection_snapshot_path: '/tmp/hydraos-test-snapshots',
    },
    telemetry: { traces_enabled: false },
  };
}

function transportOpts(call = 0): GrpcTransportOptions {
  return createGrpcTransportMock.mock.calls[call]?.[0] as unknown as GrpcTransportOptions;
}

// Guards the integration wiring: deleting the bearerTokenInterceptor line in
// pool.ts must fail here, not only in the interceptor's own unit tests.
describe('TransportPool auth wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('threads the bearer-token interceptor (built from the shared credential holder) into every new transport', () => {
    const credentials = new CredentialHolder('test-token');
    const pool = createTransportPool(makeConfig(), credentials);

    pool.getClient('https://bridge-a.example:443');

    expect(bearerTokenInterceptor).toHaveBeenCalledWith(credentials);
    const builtInterceptor = vi.mocked(bearerTokenInterceptor).mock.results[0]?.value;
    expect(createGrpcTransportMock).toHaveBeenCalledTimes(1);
    const opts = transportOpts();
    expect(opts.baseUrl).toBe('https://bridge-a.example:443');
    expect(opts.interceptors?.[0]).toBe(builtInterceptor);
  });

  it('keeps the bearer-token interceptor first when the factory supplies its own interceptors', () => {
    const extraInterceptor = vi.fn();
    const pool = createTransportPool(makeConfig(), new CredentialHolder('test-token'), (baseUrl) => ({
      baseUrl,
      interceptors: [extraInterceptor as never],
    }));

    pool.getClient('https://bridge-b.example:443');

    const builtInterceptor = vi.mocked(bearerTokenInterceptor).mock.results[0]?.value;
    expect(transportOpts().interceptors).toEqual([builtInterceptor, extraInterceptor]);
  });
});

// connect-node ignores the transport's ping knobs and nodeOptions once a sessionManager is supplied,
// so keepalive and TLS only take effect through the Http2SessionManager the pool builds.
describe('TransportPool HTTP/2 session manager', () => {
  let tlsDir: string | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (tlsDir !== undefined) rmSync(tlsDir, { recursive: true, force: true });
    tlsDir = undefined;
  });

  it('builds one session manager per transport from the keepalive policy and the factory TLS options', () => {
    tlsDir = mkdtempSync(join(tmpdir(), 'pool-wiring-'));
    const caPath = join(tlsDir, 'ca.pem');
    writeFileSync(caPath, 'test-ca');
    const config = makeConfig();
    config.tls.ca_bundle_path = caPath;
    const pool = createTransportPool(config, new CredentialHolder('test-token'));

    pool.getClient('https://bridge-a.example:443');
    pool.getClient('https://bridge-a.example:443');
    pool.getClient('https://bridge-b.example:443');

    expect(sessionManagerCtor).toHaveBeenCalledTimes(2);
    const keepalive = { pingIntervalMs: 15_000, pingTimeoutMs: 5_000, pingIdleConnection: true };
    const nodeOptions = { ca: Buffer.from('test-ca'), rejectUnauthorized: true };
    expect(sessionManagerCtor).toHaveBeenNthCalledWith(
      1,
      expect.any(Http2SessionManager),
      'https://bridge-a.example:443',
      keepalive,
      nodeOptions,
    );
    expect(sessionManagerCtor).toHaveBeenNthCalledWith(
      2,
      expect.any(Http2SessionManager),
      'https://bridge-b.example:443',
      keepalive,
      nodeOptions,
    );
  });

  it('hands the transport the server-ended-streams wrapper over the manager it built', () => {
    const pool = createTransportPool(makeConfig(), new CredentialHolder('test-token'));

    pool.getClient('https://bridge-a.example:443');

    const built = sessionManagerCtor.mock.calls[0]?.[0];
    expect(built).toBeInstanceOf(Http2SessionManager);
    expect(closeServerEndedStreams).toHaveBeenCalledTimes(1);
    expect(closeServerEndedStreams).toHaveBeenCalledWith(built);
    const wrapper = vi.mocked(closeServerEndedStreams).mock.results[0]?.value;
    expect(wrapper).toBeDefined();
    expect(transportOpts().sessionManager).toBe(wrapper);
  });

  it('lets a transport factory override the pool keepalive policy on the session manager', () => {
    const pool = createTransportPool(makeConfig(), new CredentialHolder('test-token'), (baseUrl) => ({
      baseUrl,
      pingIntervalMs: 60_000,
    }));

    pool.getClient('https://bridge-a.example:443');

    expect(sessionManagerCtor).toHaveBeenCalledWith(
      expect.any(Http2SessionManager),
      'https://bridge-a.example:443',
      { pingIntervalMs: 60_000, pingTimeoutMs: 5_000, pingIdleConnection: true },
      undefined,
    );
  });

  it('wraps a factory-supplied session manager instead of replacing it', () => {
    const own = new Http2SessionManager('https://bridge-c.example:443');
    sessionManagerCtor.mockClear();
    const pool = createTransportPool(makeConfig(), new CredentialHolder('test-token'), (baseUrl) => ({
      baseUrl,
      sessionManager: own,
    }));

    pool.getClient('https://bridge-c.example:443');

    expect(sessionManagerCtor).not.toHaveBeenCalled();
    expect(closeServerEndedStreams).toHaveBeenCalledWith(own);
    const opts = transportOpts();
    expect(opts.sessionManager).toBe(vi.mocked(closeServerEndedStreams).mock.results[0]?.value);
    expect(opts.sessionManager).not.toBe(own);
  });
});
