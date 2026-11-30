import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from '../../config';
import { setLogSink, type BufferedEntry } from '../../logger';
import { CredentialHolder } from '../credential';
import { createSiblingTransportPool, createTransportPool, type TransportFactory } from '../pool';

const credentials = new CredentialHolder('test-token');

function makeConfig(overrides: Partial<AgentConfig> = {}): AgentConfig {
  return {
    device_id: 'test-device',
    zone_id: '00000000-0000-4000-8000-000000000001',
    insecure: false,
    bridges: [{ address: 'bridge-a.example:443' }],
    auth: { token: 'test-token' },
    tls: {
      ca_bundle_path: '/nonexistent/ca.crt',
      reject_unauthorized: false,
    },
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
    ...overrides,
  };
}

describe('TransportPool', () => {
  let factory: TransportFactory;

  beforeEach(() => {
    factory = vi.fn().mockImplementation((baseUrl: string) => ({
      baseUrl,
    }));
  });

  it('creates a client on first getClient and reuses on second', () => {
    const pool = createTransportPool(makeConfig(), credentials, factory);
    const addr = 'https://bridge-a.example:443';

    const c1 = pool.getClient(addr);
    const c2 = pool.getClient(addr);

    expect(c1).toBe(c2);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('creates separate clients for different addresses', () => {
    const pool = createTransportPool(makeConfig(), credentials, factory);

    pool.getClient('https://bridge-a.example:443');
    pool.getClient('https://bridge-b.example:443');

    expect(factory).toHaveBeenCalledTimes(2);
    expect(pool.listAddresses()).toEqual(['https://bridge-a.example:443', 'https://bridge-b.example:443']);
  });

  it('removeZctrl evicts the entry', () => {
    const pool = createTransportPool(makeConfig(), credentials, factory);
    pool.getClient('https://bridge-a.example:443');
    expect(pool.listAddresses()).toHaveLength(1);

    pool.removeZctrl('https://bridge-a.example:443');

    expect(pool.listAddresses()).toHaveLength(0);
  });

  it('removeZctrl is a no-op for unknown addresses', () => {
    const pool = createTransportPool(makeConfig(), credentials, factory);
    pool.removeZctrl('https://nonexistent:443');
    expect(pool.listAddresses()).toHaveLength(0);
  });

  it('getClient creates a fresh client after removeZctrl', () => {
    const pool = createTransportPool(makeConfig(), credentials, factory);
    const addr = 'https://bridge-a.example:443';

    const c1 = pool.getClient(addr);
    pool.removeZctrl(addr);
    const c2 = pool.getClient(addr);

    expect(c1).not.toBe(c2);
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it('warns at pool creation when TLS verification is disabled', () => {
    const captured: BufferedEntry[] = [];
    setLogSink((e) => captured.push(e));
    try {
      createTransportPool(makeConfig(), credentials, factory);
    } finally {
      setLogSink(null);
    }
    expect(captured.some((e) => e.log_level === 'warn' && e.message.includes('DISABLED'))).toBe(true);
  });

  it('does not warn when TLS verification is enabled', () => {
    const captured: BufferedEntry[] = [];
    setLogSink((e) => captured.push(e));
    try {
      createTransportPool(
        makeConfig({ tls: { ca_bundle_path: undefined, reject_unauthorized: true } }),
        credentials,
        factory,
      );
    } finally {
      setLogSink(null);
    }
    expect(captured.filter((e) => e.log_level === 'warn')).toEqual([]);
  });

  it('warns at pool creation when insecure=true routes traffic over plaintext h2c', () => {
    const captured: BufferedEntry[] = [];
    setLogSink((e) => captured.push(e));
    try {
      createTransportPool(
        makeConfig({ insecure: true, tls: { ca_bundle_path: undefined, reject_unauthorized: true } }),
        credentials,
        factory,
      );
    } finally {
      setLogSink(null);
    }
    expect(captured.some((e) => e.log_level === 'warn' && e.message.includes('INSECURE plaintext-h2c'))).toBe(true);
  });
});

// The sibling pool keeps log/trace RPCs off the OpenSession connection: a ReportLogs burst
// trips HTTP/2 flood protection there and the resulting GOAWAY kills the session itself.
describe('createSiblingTransportPool', () => {
  let factory: TransportFactory;

  beforeEach(() => {
    factory = vi.fn().mockImplementation((baseUrl: string) => ({ baseUrl }));
  });

  it('mints its own transport for an address the primary already holds', () => {
    const config = makeConfig();
    const primary = createTransportPool(config, credentials, factory);
    const sibling = createSiblingTransportPool(primary, config, credentials, factory);
    const addr = 'https://bridge-a.example:443';

    const primaryClient = primary.getClient(addr);
    const siblingClient = sibling.getClient(addr);

    expect(siblingClient).not.toBe(primaryClient);
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it('reuses its own transport across calls', () => {
    const config = makeConfig();
    const primary = createTransportPool(config, credentials, factory);
    const sibling = createSiblingTransportPool(primary, config, credentials, factory);
    const addr = 'https://bridge-a.example:443';

    expect(sibling.getClient(addr)).toBe(sibling.getClient(addr));
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('reports the primary address set, not its own', () => {
    const config = makeConfig();
    const primary = createTransportPool(config, credentials, factory);
    const sibling = createSiblingTransportPool(primary, config, credentials, factory);

    // Telemetry must ship to zone controllers the session loops know about even before it
    // has opened a transport of its own to any of them.
    primary.getClient('https://bridge-a.example:443');
    expect(sibling.listAddresses()).toEqual(['https://bridge-a.example:443']);

    sibling.getClient('https://bridge-b.example:443');
    expect(sibling.listAddresses()).toEqual(['https://bridge-a.example:443']);
  });

  it('removeZctrl drops only its own transport', () => {
    const config = makeConfig();
    const primary = createTransportPool(config, credentials, factory);
    const sibling = createSiblingTransportPool(primary, config, credentials, factory);
    const addr = 'https://bridge-a.example:443';

    const primaryClient = primary.getClient(addr);
    sibling.getClient(addr);
    sibling.removeZctrl(addr);

    expect(primary.getClient(addr)).toBe(primaryClient);
    expect(primary.listAddresses()).toEqual([addr]);
  });
});
