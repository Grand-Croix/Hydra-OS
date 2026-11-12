import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FleetConfigWriteSchema } from '@repo/local-lab-contract';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const execFileMock = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async (orig) => ({
  ...(await orig<typeof import('node:child_process')>()),
  execFile: (...a: unknown[]) => execFileMock(...a),
}));

import { FleetTopologyService, maskBmcPassword } from '../fleet-topology.service';
import { desiredFleetSource, engineAnswers } from './engine-harness';

let stateDir: string;
let engineSaw: Record<string, unknown>[];
beforeEach(() => {
  stateDir = mkdtempSync(join(tmpdir(), 'lab-state-'));
  vi.stubEnv('DEVENV_STATE', stateDir);
  engineSaw = [];
  execFileMock.mockReset();
  execFileMock.mockImplementation(engineAnswers(engineSaw));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(stateDir, { recursive: true, force: true });
});

const vmNode = (over: Record<string, unknown> = {}) => ({
  name: 'vm-1',
  zone: 'sim-zone',
  ipmi_mac: 'aa:bb:cc:00:00:01',
  data_mac: 'aa:bb:cc:00:00:02',
  cpus: 2,
  memory_mb: 2048,
  disk_gb: 20,
  disks: [],
  passthrough: [],
  nics: [],
  data_mtu: null,
  arch: null,
  network_type: null,
  ip: null,
  bmc_ip: null,
  bmc: null,
  ...over,
});

const putBody = (nodes: ReturnType<typeof vmNode>[], bmcDefaults?: { username: string; password: string }) => ({
  mode: 'vm' as const,
  nodes,
  bmcDefaults,
  baremetal: { nics: [], arch: 'amd64' as const, bmcDefaults: { username: '', password: '' }, nodes: [] },
});

const svcWithStored = (stored: { defaults?: object; nodes?: object }) => {
  const setFleetConfig = vi.fn().mockReturnValue([]);
  const overlay = {
    fleetConfig: () => ({
      network: { cidr: '192.168.200.0/24', bmc_cidr: '192.168.105.0/24' },
      defaults: stored.defaults ?? {},
      nodes: stored.nodes ?? {},
    }),
    setFleetConfig,
    baremetalConfig: () => null,
    fleetMode: () => 'vm',
    fleetZones: () => ['sim-zone'],
    zonesMeta: () => [{ name: 'sim-zone', index: 0, bridges: 1 }],
    fleetCustomized: () => true,
  };
  const rendered = { renderDesiredFleetYaml: () => Promise.resolve(desiredFleetSource()) };
  return { svc: new FleetTopologyService({} as never, overlay as never, rendered as never, { liveEnv: () => Promise.resolve(null) }), setFleetConfig };
};

describe('FleetTopologyService.putConfig — a masked bmc password means "leave it"', () => {
  it('stores the kept password rather than the mask when the client echoes it back', async () => {
    const { svc, setFleetConfig } = svcWithStored({ defaults: { bmc: { username: 'admin', password: 'real' } } });

    await svc.putConfig(putBody([vmNode()], { username: 'admin', password: '***' }));

    expect(setFleetConfig).toHaveBeenCalledWith(
      expect.objectContaining({ bmcDefaults: { username: 'admin', password: 'real' } }),
      undefined,
    );
    expect(engineSaw[0].defaults).toMatchObject({ bmc: { username: 'admin', password: 'real' } });
  });

  it('stores a genuinely new password', async () => {
    const { svc, setFleetConfig } = svcWithStored({ defaults: { bmc: { username: 'admin', password: 'real' } } });

    await svc.putConfig(putBody([vmNode()], { username: 'admin', password: 'fresh' }));

    expect(setFleetConfig).toHaveBeenCalledWith(
      expect.objectContaining({ bmcDefaults: { username: 'admin', password: 'fresh' } }),
      undefined,
    );
  });

  it('resolves a per-node masked password against that node by name', async () => {
    const { svc, setFleetConfig } = svcWithStored({
      nodes: { 'vm-1': { ...vmNode(), bmc: { username: 'admin', password: 'node-real' } } },
    });

    await svc.putConfig(putBody([vmNode({ bmc: { username: 'admin', password: '***' } })]));

    const spec = setFleetConfig.mock.calls[0][0].nodes[0];
    expect(spec.bmc?.password).not.toBe('***');
  });
});

describe('maskBmcPassword — the read never hands out a bmc credential', () => {
  it('masks a stored password', () => {
    expect(maskBmcPassword('admin')).toBe('***');
  });

  it('hands out a mask the write schema lets round-trip', () => {
    const body = putBody([vmNode()], { username: 'admin', password: maskBmcPassword('admin') });
    expect(FleetConfigWriteSchema.safeParse(body).success).toBe(true);
  });

  it('leaves an unset password empty so "none" and "hidden" stay distinguishable', () => {
    expect(maskBmcPassword('')).toBe('');
    expect(maskBmcPassword(undefined)).toBe('');
  });
});
