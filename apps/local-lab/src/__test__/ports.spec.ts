import { homedir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const CLEAR = [
  'HUB_PUBLIC_HOST',
  'HUB_BROWSER_HOST',
  'LOOPBACK_HOST',
  'LAB_PORT',
  'LAB_WEB_PORT',
  'NGINX_PORT',
  'PG_PORT',
  'REDIS_PORT',
  'HUB_WEB_PORT',
  'THANOS_QUERY_HTTP_PORT',
  'HUB_API_PORT_BASE',
  'HUB_API_PORT_STEP',
  'SPOKE_PORT_BASE',
  'SPOKE_PORT_STEP',
  'SPOKE_GRPC_BASE',
  'SPOKE_GRPC_STEP',
];

const freshPorts = async () => {
  vi.resetModules();
  for (const k of CLEAR) vi.stubEnv(k, '');
  return import('../ports');
};

describe('primeNixPorts', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it('adopts a flat port from the eval', async () => {
    const { PORTS, primeNixPorts } = await freshPorts();
    primeNixPorts({ nginx: 28888 });
    expect(PORTS.nginx).toBe(28888);
  });

  it('adopts a base and step pair from the eval', async () => {
    const { PORTS, primeNixPorts } = await freshPorts();
    primeNixPorts({ spoke: { base: 20500, step: 3 } });
    expect(PORTS.spoke).toEqual({ base: 20500, step: 3 });
  });

  it('maps the postgres eval key onto PORTS.pg', async () => {
    const { PORTS, primeNixPorts } = await freshPorts();
    primeNixPorts({ postgres: 25432 });
    expect(PORTS.pg).toBe(25432);
  });

  it('keeps the bootstrap port when the eval reports zero', async () => {
    const { PORTS, primeNixPorts } = await freshPorts();
    primeNixPorts({ nginx: 0 });
    expect(PORTS.nginx).toBe(8888);
  });

  it('keeps the bootstrap port when the eval reports a value above the tcp range', async () => {
    const { PORTS, primeNixPorts } = await freshPorts();
    primeNixPorts({ nginx: 65536 });
    expect(PORTS.nginx).toBe(8888);
  });

  it('keeps the bootstrap port when the eval reports a non-numeric value', async () => {
    const { PORTS, primeNixPorts } = await freshPorts();
    primeNixPorts({ nginx: 'eighty-eighty-eight' });
    expect(PORTS.nginx).toBe(8888);
  });

  it('adopts a port the eval reports as a numeric string', async () => {
    const { PORTS, primeNixPorts } = await freshPorts();
    primeNixPorts({ nginx: '28888' });
    expect(PORTS.nginx).toBe(28888);
  });

  it('keeps the bootstrap pair when the eval omits step', async () => {
    const { PORTS, primeNixPorts } = await freshPorts();
    primeNixPorts({ spoke: { base: 20500 } });
    expect(PORTS.spoke).toEqual({ base: 8000, step: 1 });
  });

  it('keeps the bootstrap pair when the pair base is out of the tcp range', async () => {
    const { PORTS, primeNixPorts } = await freshPorts();
    primeNixPorts({ spoke: { base: 0, step: 1 } });
    expect(PORTS.spoke).toEqual({ base: 8000, step: 1 });
  });

  it('keeps the bootstrap pair when the pair step is not an integer', async () => {
    const { PORTS, primeNixPorts } = await freshPorts();
    primeNixPorts({ spoke: { base: 20500, step: 1.5 } });
    expect(PORTS.spoke).toEqual({ base: 8000, step: 1 });
  });

  it('keeps the bootstrap pair when the eval reports null for a pair key', async () => {
    const { PORTS, primeNixPorts } = await freshPorts();
    primeNixPorts({ spoke: null });
    expect(PORTS.spoke).toEqual({ base: 8000, step: 1 });
  });

  it('lets a later prime replace an earlier value', async () => {
    const { PORTS, primeNixPorts } = await freshPorts();
    primeNixPorts({ nginx: 28888 });
    primeNixPorts({ nginx: 38888 });
    expect(PORTS.nginx).toBe(38888);
  });

  it('leaves an earlier value in place when a later prime omits the key', async () => {
    const { PORTS, primeNixPorts } = await freshPorts();
    primeNixPorts({ nginx: 28888 });
    primeNixPorts({ redis: 26379 });
    expect(PORTS.nginx).toBe(28888);
    expect(PORTS.redis).toBe(26379);
  });

  it('lets the environment outrank a primed eval value', async () => {
    const { PORTS, primeNixPorts } = await freshPorts();
    primeNixPorts({ nginx: 28888 });
    vi.stubEnv('NGINX_PORT', '39999');
    expect(PORTS.nginx).toBe(39999);
  });

  it('lets the environment outrank a primed pair, field by field', async () => {
    const { PORTS, primeNixPorts } = await freshPorts();
    primeNixPorts({ spoke: { base: 20500, step: 3 } });
    vi.stubEnv('SPOKE_PORT_BASE', '30500');
    expect(PORTS.spoke).toEqual({ base: 30500, step: 3 });
  });
  it('reports the count it adopted and names nothing when every value is usable', async () => {
    const { primeNixPorts } = await freshPorts();
    expect(primeNixPorts({ nginx: 28888, spoke: { base: 20500, step: 3 } })).toEqual({ adopted: 2, skipped: [] });
  });

  it('names every key it dropped, so a bad eval shape is not silent', async () => {
    const { primeNixPorts } = await freshPorts();
    expect(primeNixPorts({ nginx: 0, spoke: { base: 20500 }, redis: 26379 })).toEqual({
      adopted: 1,
      skipped: ['nginx', 'spoke'],
    });
  });
});

describe('URLS — the three audiences', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  const freshUrls = async (env: Record<string, string> = {}) => {
    vi.resetModules();
    for (const k of CLEAR) vi.stubEnv(k, '');
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const mod = await import('../ports');
    mod.primeNixPorts({ hubApi: { base: 3000, step: 2 }, hubWeb: 5173 });
    return mod;
  };

  it('dials loopback, never the public host, so a bind-address move cannot break a hub call', async () => {
    const { URLS } = await freshUrls({ HUB_BROWSER_HOST: '10.0.0.4' });

    expect(URLS.dial.hubApi).toBe('http://127.0.0.1:3000');
    expect(URLS.hubBase).toBe(URLS.dial.hubApi);
  });

  it('sends the browser audience to the host lan.bindAddress named', async () => {
    const { URLS } = await freshUrls({ HUB_BROWSER_HOST: '10.0.0.4' });

    expect(URLS.browser).toEqual({ hubApi: 'http://10.0.0.4:3000', hubWeb: 'http://10.0.0.4:5173' });
  });

  it('keeps the local audience on this box, so a developer url survives the host move', async () => {
    const { URLS } = await freshUrls({ HUB_BROWSER_HOST: '10.0.0.4' });

    expect(URLS.local.hubApi).toBe('http://localhost:3000');
  });

  it('falls back to the public host when only it declares a name', async () => {
    const { URLS } = await freshUrls({ HUB_PUBLIC_HOST: '10.0.0.9' });

    expect(URLS.browser.hubApi).toBe('http://10.0.0.9:3000');
  });

  it('falls back to localhost when neither host is declared', async () => {
    const { URLS } = await freshUrls();

    expect(URLS.browser.hubApi).toBe(URLS.local.hubApi);
  });
});

describe('stackEnv', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it('points the hub, lab and spoke urls at this slot, not at the slot 0 defaults', async () => {
    const ports = await freshPorts();
    vi.stubEnv('HUB_API_PORT_BASE', '20000');
    vi.stubEnv('LAB_PORT', '20002');
    vi.stubEnv('SPOKE_PORT_BASE', '20010');

    expect(ports.stackEnv()).toMatchObject({
      SIM_HUB_URL: 'http://127.0.0.1:20000',
      LOCAL_HYDRAOS_URL: 'http://127.0.0.1:20002',
      SIM_BRIDGE_URL: 'http://127.0.0.1:20010',
    });
  });

  it('stackEnv resolves SIM_HUB_URL to URLS.dial.hubApi and SIM_BRIDGE_URL to the spoke base', async () => {
    const ports = await freshPorts();
    vi.stubEnv('HUB_API_PORT_BASE', '21100');
    vi.stubEnv('SPOKE_PORT_BASE', '21020');

    const env = ports.stackEnv();

    expect(env.SIM_HUB_URL).toBe('http://127.0.0.1:21100');
    expect(env.SIM_HUB_URL).toBe(ports.URLS.dial.hubApi);
    expect(env.SIM_BRIDGE_URL).toBe('http://127.0.0.1:21020');
  });

  it('tells the engine the spoke and hub of this slot instead of its :8000 and :3000 defaults', async () => {
    const ports = await freshPorts();
    vi.stubEnv('HUB_API_PORT_BASE', '21100');
    vi.stubEnv('SPOKE_PORT_BASE', '21020');

    expect(ports.stackEnv()).toMatchObject({
      BRIDGE_ENDPOINT: 'http://127.0.0.1:21020',
      HUB_ENDPOINT: 'http://127.0.0.1:21100',
    });
  });

  it('hands every child the state root and fleet file this lab runs against', async () => {
    const ports = await freshPorts();
    vi.stubEnv('LOCAL_STATE', '/home/dev/.local/share/local-s2');
    vi.stubEnv('LOCAL_FLEET_PATH', '/repo/.devenv/state/fleet.yaml');

    expect(ports.stackEnv()).toMatchObject({
      LOCAL_STATE: '/home/dev/.local/share/local-s2',
      LOCAL_FLEET_PATH: '/repo/.devenv/state/fleet.yaml',
    });
  });

  it('hands the engine slot 0 its legacy storage tree', async () => {
    vi.stubEnv('STACK_SLOT', '0');
    const ports = await freshPorts();

    expect(ports.stackEnv().BRIDGE_PERSISTENT_STORAGE).toBe('/tmp/hydraos-dev');
  });

  it('hands the engine a slot-suffixed storage tree so it never builds into slot 0', async () => {
    vi.stubEnv('STACK_SLOT', '3');
    const ports = await freshPorts();

    expect(ports.stackEnv().BRIDGE_PERSISTENT_STORAGE).toBe('/tmp/hydraos-dev-s3');
  });

  it('falls back to the engine state root and the devenv fleet file when the lab names neither', async () => {
    const ports = await freshPorts();
    vi.stubEnv('LOCAL_STATE', '');
    vi.stubEnv('LOCAL_FLEET_PATH', '');
    vi.stubEnv('DEVENV_STATE', '/repo/.devenv/state');

    expect(ports.stackEnv()).toMatchObject({
      LOCAL_STATE: join(homedir(), '.local/share/local'),
      LOCAL_FLEET_PATH: '/repo/.devenv/state/fleet.yaml',
    });
  });
});
