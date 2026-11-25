import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AgentConfig, loadConfig } from '../config';

function writeYaml(dir: string, contents: string): string {
  const path = join(dir, 'agent.yaml');
  writeFileSync(path, contents);
  return path;
}

describe('loadConfig CA-bundle readability guard', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'agent-config-test-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('accepts the config when reject_unauthorized=true and the CA bundle exists', () => {
    const caPath = join(dir, 'ca.crt');
    writeFileSync(caPath, '---CA---');

    const configPath = writeYaml(
      dir,
      `
device_id: dev-1
zone_id: "00000000-0000-4000-8000-000000000001"
bridges:
  - address: bridge.test:443
auth:
  token: test-token
tls:
  ca_bundle_path: ${caPath}
  reject_unauthorized: true
`.trim(),
    );

    expect(() => loadConfig(configPath)).not.toThrow();
  });

  it('throws when reject_unauthorized=true and the CA bundle is missing', () => {
    const configPath = writeYaml(
      dir,
      `
device_id: dev-1
zone_id: "00000000-0000-4000-8000-000000000001"
bridges:
  - address: bridge.test:443
auth:
  token: test-token
tls:
  ca_bundle_path: /definitely/not/here/ca.crt
  reject_unauthorized: true
`.trim(),
    );

    expect(() => loadConfig(configPath)).toThrow(/TLS/);
    expect(() => loadConfig(configPath)).toThrow(/ca\.crt/);
  });

  it('allows a missing CA bundle when reject_unauthorized=false', () => {
    const configPath = writeYaml(
      dir,
      `
device_id: dev-1
zone_id: "00000000-0000-4000-8000-000000000001"
bridges:
  - address: bridge.test:443
auth:
  token: test-token
tls:
  ca_bundle_path: /definitely/not/here/ca.crt
  reject_unauthorized: false
`.trim(),
    );

    expect(() => loadConfig(configPath)).not.toThrow();
  });

  it('allows omitting ca_bundle_path so Node uses the system trust store', () => {
    const configPath = writeYaml(
      dir,
      `
device_id: dev-1
zone_id: "00000000-0000-4000-8000-000000000001"
bridges:
  - address: bridge.test:443
auth:
  token: test-token
tls:
  reject_unauthorized: true
`.trim(),
    );

    expect(() => loadConfig(configPath)).not.toThrow();
    const cfg = loadConfig(configPath);
    expect(cfg.tls.ca_bundle_path).toBeUndefined();
    expect(cfg.tls.reject_unauthorized).toBe(true);
  });
});

describe('auth section', () => {
  it('accepts a token string', () => {
    const parsed = AgentConfig.parse({
      device_id: 'd',
      zone_id: '00000000-0000-4000-8000-000000000001',
      bridges: [{ address: 'bridge.test:443' }],
      auth: { token: 'deadbeef' },
    });
    expect(parsed.auth.token).toBe('deadbeef');
  });

  it('rejects missing auth section', () => {
    expect(() =>
      AgentConfig.parse({
        device_id: 'd',
        zone_id: '00000000-0000-4000-8000-000000000001',
        bridges: [{ address: 'bridge.test:443' }],
      }),
    ).toThrow();
  });

  it('accepts a bootstrap token file instead of a token', () => {
    const parsed = AgentConfig.parse({
      device_id: 'd',
      zone_id: '00000000-0000-4000-8000-000000000001',
      bridges: [{ address: 'bridge.test:443' }],
      auth: { bootstrap_token_file: '/run/brokkr/bootstrap-token', credential_path: '/run/x/cred' },
    });
    expect(parsed.auth).toEqual({
      bootstrap_token_file: '/run/brokkr/bootstrap-token',
      credential_path: '/run/x/cred',
    });
  });

  it('rejects both a token and a bootstrap token file', () => {
    expect(() =>
      AgentConfig.parse({
        device_id: 'd',
        zone_id: '00000000-0000-4000-8000-000000000001',
        bridges: [{ address: 'bridge.test:443' }],
        auth: { token: 'deadbeef', bootstrap_token_file: '/run/brokkr/bootstrap-token' },
      }),
    ).toThrow(/exactly one of auth.token or auth.bootstrap_token_file/);
  });

  it('rejects an auth section with neither a token nor a bootstrap token file', () => {
    expect(() =>
      AgentConfig.parse({
        device_id: 'd',
        zone_id: '00000000-0000-4000-8000-000000000001',
        bridges: [{ address: 'bridge.test:443' }],
        auth: {},
      }),
    ).toThrow(/exactly one of auth.token or auth.bootstrap_token_file/);
  });

  it('rejects an empty bootstrap token file path', () => {
    expect(() =>
      AgentConfig.parse({
        device_id: 'd',
        zone_id: '00000000-0000-4000-8000-000000000001',
        bridges: [{ address: 'bridge.test:443' }],
        auth: { bootstrap_token_file: '' },
      }),
    ).toThrow();
  });

  it('rejects empty token', () => {
    expect(() =>
      AgentConfig.parse({
        device_id: 'd',
        zone_id: '00000000-0000-4000-8000-000000000001',
        bridges: [{ address: 'bridge.test:443' }],
        auth: { token: '' },
      }),
    ).toThrow();
  });
});

describe('agent section defaults', () => {
  const BASE = {
    device_id: 'd',
    zone_id: '00000000-0000-4000-8000-000000000001',
    bridges: [{ address: 'bridge.test:443' }],
    auth: { token: 'deadbeef' },
  };

  it('pins every defaulted knob when the agent block is absent', () => {
    const parsed = AgentConfig.parse(BASE);
    expect(parsed.agent).toEqual({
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
      collection_snapshot_path: '/var/lib/brokkr/collections',
    });
  });

  it('fills unspecified knobs when the agent block is partial', () => {
    const parsed = AgentConfig.parse({ ...BASE, agent: { heartbeat_interval_ms: 5_000 } });
    expect(parsed.agent.heartbeat_interval_ms).toBe(5_000);
    expect(parsed.agent.heartbeat_timeout_ms).toBe(90_000);
    expect(parsed.agent.max_concurrent_dispatches).toBe(96);
  });

  it('rejects a reconnect_backoff_initial_ms below the 250ms jitter floor', () => {
    expect(() => AgentConfig.parse({ ...BASE, agent: { reconnect_backoff_initial_ms: 100 } })).toThrow();
  });

  it('strips unknown top-level keys (e.g. the retired phone_home block) instead of rejecting', () => {
    const parsed = AgentConfig.parse({ ...BASE, phone_home: { endpoint: 'https://hub.test' } });
    expect('phone_home' in parsed).toBe(false);
  });
});

describe('retired role key', () => {
  const BASE = {
    device_id: 'd',
    zone_id: '00000000-0000-4000-8000-000000000001',
    bridges: [{ address: 'bridge.test:443' }],
    auth: { token: 'deadbeef' },
  };

  it('strips the role key already rendered into installed zone controller agent.yaml files', () => {
    const parsed = AgentConfig.parse({ ...BASE, role: 'bridge-host' });
    expect('role' in parsed).toBe(false);
  });
});

describe('telemetry section', () => {
  const BASE = {
    device_id: 'd',
    zone_id: '00000000-0000-4000-8000-000000000001',
    bridges: [{ address: 'bridge.test:443' }],
    auth: { token: 'deadbeef' },
  };

  it('defaults traces_enabled to false when the block is absent (older rendered YAML)', () => {
    const parsed = AgentConfig.parse(BASE);
    expect(parsed.telemetry.traces_enabled).toBe(false);
  });

  it('accepts an explicit traces_enabled: true', () => {
    const parsed = AgentConfig.parse({ ...BASE, telemetry: { traces_enabled: true } });
    expect(parsed.telemetry.traces_enabled).toBe(true);
  });
});

describe('stacks section', () => {
  const BASE = {
    device_id: 'd',
    zone_id: '00000000-0000-4000-8000-000000000001',
    bridges: [{ address: 'bridge.test:443' }],
    auth: { token: 'deadbeef' },
  };

  it('leaves stacks unset when the block is absent', () => {
    expect(AgentConfig.parse(BASE).stacks).toBeUndefined();
  });

  it('defaults enabled to false inside an empty block', () => {
    expect(AgentConfig.parse({ ...BASE, stacks: {} }).stacks).toEqual({ enabled: false });
  });

  it('accepts an explicit enabled: true', () => {
    expect(AgentConfig.parse({ ...BASE, stacks: { enabled: true } }).stacks).toEqual({ enabled: true });
  });

  it('ignores unknown sibling keys', () => {
    const parsed = AgentConfig.parse({ ...BASE, stacks: { enabled: true, future_knob: 1 }, other_block: {} });
    expect(parsed.stacks).toEqual({ enabled: true });
  });
});
