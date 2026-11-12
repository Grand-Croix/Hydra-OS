import { ConflictException } from '@nestjs/common';
import { dump as dumpYaml, load as loadYaml } from 'js-yaml';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, vi } from 'vitest';

import { APPLY_SATISFIES, type FleetPlanes } from '@repo/local-lab-contract';

import { STACK_SLOT } from '../../ports';
import { NULL_OP_LEASE_GATE, type OpLeaseGate } from '../../runner/op-lease-gate';
import { NULL_RUN_SINK } from '../../runner/run-sink';
import { RunnerService, type RunState } from '../../runner/runner.service';
import { ScenarioLeaseService } from '../../scenario/run/scenario-lease.service';
import { SudoService } from '../../sudo/sudo.service';
import { VM_ONLY } from '../applied-manifest';
import { OverlayStoreService } from '../overlay-store';
import type { PcProcess, PcProcessConfig, ProcessComposeClient, ProjectUpdate } from '../process-compose.client';
import { RedeployService } from '../redeploy.service';
import { RenderedConfigService, type CatalogEntry } from '../rendered-config.service';
import { NULL_RESTART_LAUNCHER } from '../restart-launcher';
import { StackRegistryClient } from '../stack-registry-client';
import { StackRestartService } from '../stack-restart.service';
import { useScratchState } from './isolated-state';

const { spawnMock, seedStdout } = vi.hoisted(() => ({
  spawnMock: vi.fn(),
  seedStdout: JSON.stringify({
    portGroups: { editable: ['postgres'], readOnly: [] },
    ports: { postgres: 5432 },
    portDefaults: { postgres: 5432 },
    configModel: {
      catalog: [
        {
          path: 'telemetry.enable',
          label: 'Telemetry',
          group: 'Observability',
          description: 'Local OTEL sink toggle.',
          kind: 'bool',
          choices: [],
          default: 'false',
          editable: true,
          danger: false,
          secret: false,
          alias: [],
          overrideFrom: null,
        },
        {
          path: 'ports.postgres',
          label: 'Postgres',
          group: 'Datastores',
          description: 'Postgres listener port.',
          kind: 'port',
          choices: [],
          default: 5432,
          editable: true,
          danger: false,
          secret: false,
          alias: [],
          overrideFrom: null,
        },
      ],
      values: [
        { path: 'telemetry.enable', value: 'false' },
        { path: 'ports.postgres', value: 5432 },
      ],
      provenance: [],
    },
  }),
}));
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn: spawnMock,
  execFile: (
    _file: string,
    _args: string[],
    _opts: object,
    cb: (err: Error | null, out: { stdout: string; stderr: string }) => void,
  ) => cb(null, { stdout: seedStdout, stderr: '' }),
}));

const proc = (over: Partial<PcProcess>): PcProcess => ({ name: 'x', status: 'Running', ...over });

const catalogOf = (byName: Record<string, string>): Map<string, CatalogEntry> =>
  new Map(
    Object.entries(byName).map(([name, namespace]) => [name, { namespace, label: name, port: null, disabled: false }]),
  );

const BOTH_PLANES: FleetPlanes = { vm: true, baremetal: true };

const withApplied = (planes: FleetPlanes): void => {
  const dir = mkdtempSync(join(tmpdir(), 'lab-applied-'));
  process.env.LOCAL_STATE = dir;
  mkdirSync(join(dir, 'state', 'run'), { recursive: true });
  const manifest = {
    nodes: planes.vm ? [{ name: 'gpu-1' }] : [],
    bmNodes: planes.baremetal ? [{ name: 'metal-1' }] : [],
  };
  writeFileSync(join(dir, 'state', 'run', 'fleet-applied.json'), JSON.stringify(manifest));
};

useScratchState();

const registryHolding = (slot: number): StackRegistryClient => {
  const dir = mkdtempSync(join(tmpdir(), 'stack-registry-'));
  writeFileSync(
    join(dir, `stack-${slot}.json`),
    JSON.stringify({ slot, checkout: process.env.DEVENV_ROOT, pcDaemonPid: 0, state: 'up' }),
  );
  return new StackRegistryClient(dir);
};

const writeBringUp = async (
  procs: PcProcess[],
  processInfo: (name: string) => Promise<PcProcessConfig>,
): Promise<string> => {
  const processes: Record<string, Record<string, unknown>> = {};
  for (const { name } of procs) {
    const info = await processInfo(name);
    processes[name] = {
      command: info.command,
      environment: info.environment ?? [],
      namespace: info.namespace,
      depends_on: info.dependsOn ?? {},
    };
  }
  const path = join(mkdtempSync(join(tmpdir(), 'lab-bringup-')), 'process-compose.yaml');
  writeFileSync(path, dumpYaml({ processes }));
  return path;
};

function makeService(procs: PcProcess[], registry?: StackRegistryClient, gate: OpLeaseGate = NULL_OP_LEASE_GATE) {
  const processInfo = vi.fn(async (_name: string): Promise<PcProcessConfig> => ({}));
  const pc = {
    list: vi.fn(async () => procs.filter((p) => p.status !== 'Disabled')),
    listAll: vi.fn(async () => procs),
    start: vi.fn(async () => undefined),
    restart: vi.fn(async () => undefined),
    restartAndWait: vi.fn(async (_name: string) => true),
    waitUntilDepReady: vi.fn(async (_name: string) => true),
    stop: vi.fn(async () => undefined),
    ensureRunning: vi.fn(async () => undefined),
    ensureStopped: vi.fn(async () => undefined),
    tailError: vi.fn((): string | undefined => undefined),
    taskLogDir: vi.fn((): string => join(tmpdir(), 'lab-no-task-logs')),
    socketMtimeMs: vi.fn((): number | null => null),
    tailFileLast: vi.fn((path: string): string | undefined => readFileSync(path, 'utf8').trim().split('\n').pop()),
    projectUpdate: vi.fn(async (_path: string): Promise<ProjectUpdate> => ({ updated: [], added: [], removed: [] })),
    processInfo,
    projectConfigFiles: vi.fn(async () => [await writeBringUp(procs, processInfo)]),
  };
  const rendered = new RenderedConfigService(pc as unknown as ProcessComposeClient);
  const overlay = new OverlayStoreService(rendered, NULL_OP_LEASE_GATE, registry);
  vi.spyOn(overlay, 'planes').mockReturnValue(VM_ONLY);
  const sudo = new SudoService();
  const runner = new RunnerService(NULL_RUN_SINK);
  const stackRestart = new StackRestartService(sudo, runner, NULL_RESTART_LAUNCHER, {
    finalizeFromMarker: () => false,
  });
  const svc = new RedeployService(pc as unknown as ProcessComposeClient, rendered, overlay, runner, stackRestart, gate);
  return { svc, pc, rendered, overlay, sudo, runner, stackRestart };
}

describe('RedeployService — the scenario stack lease', () => {
  const leased = () => {
    const lease = new ScenarioLeaseService();
    lease.acquire({ kind: 'stack', scenarioRunId: 'sr1', label: 'netris-agent-upgrade', nodeIndex: null });
    return makeService([proc({ name: 'x', status: 'Running', is_ready: 'Ready' })], undefined, lease);
  };

  it('refuses a redeploy, a group reload and a process control for any caller but the lease holder', async () => {
    const { svc, pc, runner } = leased();
    const create = vi.spyOn(runner, 'create');

    expect(() => svc.redeploy()).toThrow("scenario run 'netris-agent-upgrade' (sr1)");
    expect(() => svc.reloadGroup('hub', 'other-run')).toThrow(ConflictException);
    await expect(svc.control('x', 'restart')).rejects.toBeInstanceOf(ConflictException);
    expect(create).not.toHaveBeenCalled();
    expect(pc.restart).not.toHaveBeenCalled();
  });

  it('admits the scenario run that holds the stack lease', async () => {
    const { svc, pc, rendered } = leased();
    vi.spyOn(rendered, 'dependsGraph').mockResolvedValue({});

    await expect(svc.control('x', 'restart', 'sr1')).resolves.toMatchObject({ ok: true });
    expect(pc.restart).toHaveBeenCalledWith('x');
  });
});

describe('RedeployService.control — start is idempotent', () => {
  it('does not restart a healthy running process on a start action', async () => {
    const { svc, pc, rendered } = makeService([proc({ name: 'x', status: 'Running', is_ready: 'Ready' })]);
    vi.spyOn(rendered, 'dependsGraph').mockResolvedValue({});

    const res = await svc.control('x', 'start');

    expect(res.ok).toBe(true);
    expect(res.detail).toMatch(/already running/);
    expect(pc.start).not.toHaveBeenCalled();
    expect(pc.restart).not.toHaveBeenCalled();
  });

  it('still bounces the process on an explicit restart action', async () => {
    const { svc, pc, rendered } = makeService([proc({ name: 'x', status: 'Running', is_ready: 'Ready' })]);
    vi.spyOn(rendered, 'dependsGraph').mockResolvedValue({});

    const res = await svc.control('x', 'restart');

    expect(pc.restart).toHaveBeenCalledWith('x');
    expect(res.ok).toBe(true);
  });

  it('refuses a start blocked on a down dependency and names the culprit', async () => {
    const { svc, pc, rendered } = makeService([
      proc({ name: 'hub-api', status: 'Completed', is_ready: '-' }),
      proc({ name: 'redis', status: 'Completed', is_ready: '-' }),
    ]);
    vi.spyOn(rendered, 'dependsGraph').mockResolvedValue({ 'hub-api': ['redis'] });

    const res = await svc.control('hub-api', 'start');

    expect(res.ok).toBe(false);
    expect(res.detail).toMatch(/redis is not ready/);
    expect(pc.start).not.toHaveBeenCalled();
    expect(pc.restart).not.toHaveBeenCalled();
  });
});

describe('RedeployService.control — the detail when a process does not come up', () => {
  const failedSeedLogs = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'lab-task-logs-'));
    writeFileSync(join(dir, 'sim:seed.log'), 'psql: connection refused\n');
    writeFileSync(join(dir, 'sim:seed.status'), '1\n');
    return dir;
  };

  it('names the failed init task when a process that never started left empty logs', async () => {
    const { svc, pc, rendered } = makeService([proc({ name: 'x', status: 'Completed', is_ready: '-' })]);
    vi.spyOn(rendered, 'dependsGraph').mockResolvedValue({});
    const dir = failedSeedLogs();
    pc.taskLogDir.mockReturnValue(dir);
    pc.socketMtimeMs.mockReturnValue(1_000);
    vi.useFakeTimers();
    try {
      const pending = svc.control('x', 'start');
      await vi.advanceTimersByTimeAsync(15_000);
      const res = await pending;

      expect(res).toEqual({
        ok: false,
        detail: 'x did not come up — init task sim:seed exited 1 — psql: connection refused',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a fresh failed init task wins over a stale process-log line', async () => {
    const { svc, pc, rendered } = makeService([proc({ name: 'x', status: 'Completed', is_ready: '-' })]);
    vi.spyOn(rendered, 'dependsGraph').mockResolvedValue({});
    const dir = failedSeedLogs();
    pc.taskLogDir.mockReturnValue(dir);
    pc.socketMtimeMs.mockReturnValue(1_000);
    pc.tailError.mockReturnValue('old crash from the last run');
    vi.useFakeTimers();
    try {
      const pending = svc.control('x', 'start');
      await vi.advanceTimersByTimeAsync(15_000);
      const res = await pending;

      expect(res.detail).toContain('init task sim:seed exited 1');
      expect(res.detail).not.toContain('old crash from the last run');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('RedeployService.control — control-namespace guard', () => {
  const writeCfg = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'lab-catalog-'));
    const cfgPath = join(dir, 'process-compose.yaml');
    writeFileSync(
      cfgPath,
      [
        'processes:',
        '  lab:',
        '    namespace: control',
        '    description: Control Center API',
        '    readiness_probe:',
        '      http_get:',
        '        port: 3002',
        '',
      ].join('\n'),
    );
    return cfgPath;
  };

  it('refuses to stop a control-namespace service (restart-only), without calling pc.stop', async () => {
    const { svc, pc, rendered } = makeService([proc({ name: 'lab', status: 'Running', is_ready: 'Ready' })]);
    vi.spyOn(rendered, 'renderedConfigPath').mockResolvedValue(writeCfg());

    const res = await svc.control('lab', 'stop');

    expect(res.ok).toBe(false);
    expect(res.detail).toMatch(/restart-only/);
    expect(pc.stop).not.toHaveBeenCalled();
  });
});

describe('RedeployService — telemetry apply coalescing', () => {
  const origDevenvRoot = process.env.DEVENV_ROOT;
  afterEach(() => {
    if (origDevenvRoot === undefined) delete process.env.DEVENV_ROOT;
    else process.env.DEVENV_ROOT = origDevenvRoot;
  });

  const setup = async () => {
    process.env.DEVENV_ROOT = mkdtempSync(join(tmpdir(), 'lab-telemetry-'));
    const { svc, pc, overlay, runner } = makeService([]);
    await overlay.reseed();
    overlay.recordApplied(APPLY_SATISFIES['datastore-reset'], 'run-0');
    const apply = vi
      .spyOn(
        svc as unknown as { applyTelemetry: (enable: boolean, defer: boolean) => Promise<boolean> },
        'applyTelemetry',
      )
      .mockResolvedValue(true);
    return { svc, pc, overlay, apply, runner, dir: process.env.DEVENV_ROOT };
  };

  it('serialises concurrent applies and reconciles to the last-written value', async () => {
    const { overlay, apply } = await setup();
    let releaseFirst!: (ok: boolean) => void;
    apply.mockImplementationOnce(() => new Promise<boolean>((r) => (releaseFirst = r)));

    overlay.setStackConfig({ entries: { 'telemetry.enable': 'true' } });
    overlay.setStackConfig({ entries: { 'telemetry.enable': 'false' } });

    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenNthCalledWith(1, true, false, expect.anything());

    releaseFirst(true);
    await new Promise((r) => setTimeout(r, 0));

    expect(apply).toHaveBeenCalledTimes(2);
    expect(apply).toHaveBeenNthCalledWith(2, false, false, expect.anything());
  });

  it('records each apply as a ledger run that fails when a stage failed', async () => {
    const { overlay, apply, runner } = await setup();
    apply.mockResolvedValueOnce(false);

    overlay.setStackConfig({ entries: { 'telemetry.enable': 'true' } });
    await new Promise((r) => setTimeout(r, 0));

    expect(runner.list('stack').map((r) => [r.opId, r.status])).toEqual([['telemetry-apply', 'failed']]);
  });

  it('defers the hub/spoke reload when a save both disables telemetry and rebinds a port', async () => {
    process.env.DEVENV_ROOT = mkdtempSync(join(tmpdir(), 'lab-telemetry-'));
    const { pc, rendered, overlay } = makeService([proc({ name: 'hub-api' }), proc({ name: 'spoke' })]);
    await overlay.reseed();
    overlay.recordApplied(APPLY_SATISFIES['datastore-reset'], 'run-0');
    const applyOverlay = vi.spyOn(rendered, 'applyOverlay').mockResolvedValue(null);

    overlay.setStackConfig({ entries: { 'telemetry.enable': 'true' } });
    await new Promise((r) => setTimeout(r, 10));
    applyOverlay.mockClear();
    pc.ensureRunning.mockClear();
    pc.ensureStopped.mockClear();
    pc.restart.mockClear();
    pc.restartAndWait.mockClear();

    overlay.setStackConfig({ entries: { 'telemetry.enable': 'false', 'ports.postgres': '5555' } });
    await new Promise((r) => setTimeout(r, 10));

    expect(overlay.pendingClasses()).toContain('rebind-recreate');
    expect(pc.ensureStopped).toHaveBeenCalledTimes(4);
    expect(applyOverlay).not.toHaveBeenCalled();
    expect(pc.restart).not.toHaveBeenCalled();
    expect(pc.restartAndWait).not.toHaveBeenCalled();
  });
});

describe('RedeployService.applyTelemetry — sink lifecycle', () => {
  const roster = () => [
    proc({ name: 'hub-api' }),
    proc({ name: 'hub-api-1' }),
    proc({ name: 'hub-web' }),
    proc({ name: 'hub-admin' }),
    proc({ name: 'hub-web-admin' }),
    proc({ name: 'spoke' }),
    proc({ name: 'spoke-zone2' }),
    proc({ name: 'spoke-watch' }),
    proc({ name: 'spoke-telegraf' }),
    proc({ name: 'spoke-telegraf-manager' }),
  ];

  const makeTelemetryService = (procs: PcProcess[] = roster(), graph: Record<string, string[]> = {}) => {
    const made = makeService(procs);
    vi.spyOn(made.rendered, 'catalog').mockResolvedValue(
      catalogOf(Object.fromEntries(procs.map((p) => [p.name, p.name.startsWith('hub') ? 'hub' : 'spoke']))),
    );
    vi.spyOn(made.rendered, 'dependsGraph').mockResolvedValue(graph);
    vi.spyOn(made.rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(made.overlay, 'labBridges').mockReturnValue([
      { proc: 'spoke', zone: 'sim-zone', replica: 0, port: 8000, grpc: 9082 },
      { proc: 'spoke-zone2', zone: 'zone2', replica: 0, port: 8100, grpc: 9182 },
    ]);
    return made;
  };

  const applyTelemetry = async (
    { svc, runner }: Pick<ReturnType<typeof makeService>, 'svc' | 'runner'>,
    enable: boolean,
    deferReload = false,
  ): Promise<{ ok: boolean; run: RunState }> => {
    const run = runner.create({ section: 'stack', opId: 'telemetry-apply', label: 'telemetry apply' });
    const ok = await (
      svc as unknown as { applyTelemetry: (e: boolean, d: boolean, r: RunState) => Promise<boolean> }
    ).applyTelemetry(enable, deferReload, run);
    return { ok, run };
  };

  it('starts the sink by name', async () => {
    const made = makeTelemetryService();

    await applyTelemetry(made, true);

    expect(made.pc.ensureRunning).toHaveBeenCalledTimes(4);
    for (const n of ['otel-collector', 'tempo', 'loki', 'grafana']) {
      expect(made.pc.ensureRunning).toHaveBeenCalledWith(n);
    }
    expect(made.pc.stop).not.toHaveBeenCalled();
  });

  it('restarts hub-web, hub-admin and hub-web-admin after hub-api in dependency order', async () => {
    const made = makeTelemetryService(roster(), {
      'hub-web': ['hub-api'],
      'hub-admin': ['hub-api'],
      'hub-web-admin': ['hub-admin'],
    });

    const { ok, run } = await applyTelemetry(made, true);

    const order = made.pc.restartAndWait.mock.calls.map(([name]) => name);
    expect(order).toEqual(expect.arrayContaining(['hub-api', 'hub-api-1', 'hub-web', 'hub-admin', 'hub-web-admin']));
    expect(order.indexOf('hub-api')).toBeLessThan(order.indexOf('hub-web'));
    expect(order.indexOf('hub-api')).toBeLessThan(order.indexOf('hub-admin'));
    expect(order.indexOf('hub-admin')).toBeLessThan(order.indexOf('hub-web-admin'));
    expect(order).toEqual(expect.arrayContaining(['spoke', 'spoke-zone2']));
    expect(ok).toBe(true);
    expect(run.status).toBe('running');
  });

  it('fails the telemetry-apply run naming a hub process the overlay apply left down', async () => {
    const procs = roster().map((p) => (p.name === 'hub-web' ? { ...p, status: 'Skipped' } : p));
    const made = makeTelemetryService(procs);
    made.pc.restartAndWait.mockImplementation(async (name: string) => name !== 'hub-web');
    vi.spyOn(made.runner, 'spawn').mockResolvedValue(0);

    const { ok, run } = await applyTelemetry(made, true);

    const log = run.lines.join('');
    expect(ok).toBe(false);
    expect(run.status).toBe('failed');
    expect(log).toContain('hub-web');
    expect(log).toContain('did not restart: hub-web');
    expect(log).toContain('telemetry apply: sink started');
  });

  it('never restarts spoke-watch or the telegraf siblings on a telemetry apply', async () => {
    const made = makeTelemetryService();

    await applyTelemetry(made, true);

    for (const n of ['spoke-watch', 'spoke-telegraf', 'spoke-telegraf-manager']) {
      expect(made.pc.restartAndWait).not.toHaveBeenCalledWith(n);
    }
  });

  it('scopes its overlay apply to the sink and the processes it reloads', async () => {
    const made = makeTelemetryService();
    const overlay = vi.spyOn(made.rendered, 'applyOverlay');

    await applyTelemetry(made, true);

    expect(overlay).toHaveBeenCalledWith(undefined, {
      kind: 'namespaces',
      namespaces: ['observability', 'hub', 'spoke'],
    });
  });

  it('stops the sink when disabling (tolerantly, via ensureStopped)', async () => {
    const made = makeTelemetryService([proc({ name: 'hub-api' })]);
    const { pc } = made;

    await applyTelemetry(made, false);

    expect(pc.ensureStopped).toHaveBeenCalledTimes(4);
    for (const n of ['otel-collector', 'tempo', 'loki', 'grafana']) expect(pc.ensureStopped).toHaveBeenCalledWith(n);
    expect(pc.ensureRunning).not.toHaveBeenCalled();
  });

  it('when deferred, stops the sink on disable but holds the hub/spoke reload + overlay', async () => {
    const made = makeTelemetryService();
    const { pc } = made;
    const overlay = vi.spyOn(made.rendered, 'applyOverlay');

    await applyTelemetry(made, false, true);

    expect(pc.ensureStopped).toHaveBeenCalledTimes(4);
    expect(pc.restart).not.toHaveBeenCalled();
    expect(pc.restartAndWait).not.toHaveBeenCalled();
    expect(pc.ensureRunning).not.toHaveBeenCalled();
    expect(overlay).not.toHaveBeenCalled();
  });

  it('skips the hub/spoke reload when applyOverlay fails', async () => {
    const made = makeTelemetryService();
    const { pc } = made;
    vi.spyOn(made.rendered, 'applyOverlay').mockRejectedValue(new Error('nix eval failed'));

    await applyTelemetry(made, true);

    expect(pc.ensureRunning).toHaveBeenCalledTimes(4);
    expect(pc.restart).not.toHaveBeenCalled();
    expect(pc.restartAndWait).not.toHaveBeenCalled();
  });

  it('when deferred, an enable is a no-op (waits for the Redeploy)', async () => {
    const made = makeTelemetryService();
    const { pc } = made;
    const overlay = vi.spyOn(made.rendered, 'applyOverlay');

    await applyTelemetry(made, true, true);

    expect(pc.ensureRunning).not.toHaveBeenCalled();
    expect(pc.stop).not.toHaveBeenCalled();
    expect(pc.restart).not.toHaveBeenCalled();
    expect(pc.restartAndWait).not.toHaveBeenCalled();
    expect(overlay).not.toHaveBeenCalled();
  });
});

describe('RedeployService planes-pending guards — D1.6', () => {
  afterEach(() => {
    delete process.env.LOCAL_STATE;
  });

  it('redeploy is blocked (failed run, no restart) while the desired planes differ from the applied ones', async () => {
    const { svc, pc, overlay } = makeService([proc({ name: 'hub-api', status: 'Running' })]);
    withApplied(VM_ONLY);
    vi.spyOn(overlay, 'planes').mockReturnValue(BOTH_PLANES);
    const restartSpy = vi.spyOn(svc, 'restart');

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(run.status).toBe('failed');
    expect(run.lines.some((l) => l.includes('fleet plane change is pending'))).toBe(true);
    expect(pc.restart).not.toHaveBeenCalled();
    expect(pc.restartAndWait).not.toHaveBeenCalled();
    expect(restartSpy).not.toHaveBeenCalled();
  });

  it('reloadGroup is blocked (no applyOverlay, no restart) while the desired planes differ from the applied ones', async () => {
    const { svc, pc, rendered, overlay } = makeService([]);
    withApplied(VM_ONLY);
    vi.spyOn(overlay, 'planes').mockReturnValue(BOTH_PLANES);
    const applySpy = vi.spyOn(rendered, 'applyOverlay');

    const run = svc.reloadGroup('spoke');
    await new Promise((r) => setTimeout(r, 10));

    expect(run.status).toBe('failed');
    expect(applySpy).not.toHaveBeenCalled();
    expect(pc.restart).not.toHaveBeenCalled();
    expect(pc.restartAndWait).not.toHaveBeenCalled();
  });

  it('reloadGroup proceeds (applyOverlay runs) when the desired planes equal the applied ones', async () => {
    const { svc, rendered, overlay } = makeService([]);
    withApplied(BOTH_PLANES);
    vi.spyOn(overlay, 'planes').mockReturnValue(BOTH_PLANES);
    const applySpy = vi.spyOn(rendered, 'applyOverlay').mockResolvedValue('/repo/cfg.yaml');
    vi.spyOn(rendered, 'catalog').mockResolvedValue(new Map());

    svc.reloadGroup('spoke');
    await new Promise((r) => setTimeout(r, 10));

    expect(applySpy).toHaveBeenCalled();
  });
});

describe('RedeployService — overlay apply is abort-on-throw', () => {
  beforeEach(() => {
    withApplied(VM_ONLY);
  });
  afterEach(() => {
    delete process.env.LOCAL_STATE;
  });

  it('redeploy hot path: applyOverlay rejection fails the run and issues no restarts', async () => {
    const { svc, pc, rendered, overlay } = makeService([proc({ name: 'hub-api' }), proc({ name: 'spoke' })]);
    vi.spyOn(overlay, 'planes').mockReturnValue(VM_ONLY);
    vi.spyOn(rendered, 'applyOverlay').mockRejectedValue(new Error('nix eval failed'));

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(run.status).toBe('failed');
    expect(pc.restart).not.toHaveBeenCalled();
    expect(pc.restartAndWait).not.toHaveBeenCalled();
    expect(pc.start).not.toHaveBeenCalled();
    expect(pc.stop).not.toHaveBeenCalled();
  });

  it('reloadGroup: applyOverlay rejection fails the run and issues no restarts', async () => {
    const { svc, pc, rendered } = makeService([proc({ name: 'spoke' })]);
    vi.spyOn(rendered, 'applyOverlay').mockRejectedValue(new Error('nix eval failed'));

    const run = svc.reloadGroup('spoke');
    await new Promise((r) => setTimeout(r, 10));

    expect(run.status).toBe('failed');
    expect(pc.restart).not.toHaveBeenCalled();
    expect(pc.restartAndWait).not.toHaveBeenCalled();
    expect(pc.start).not.toHaveBeenCalled();
    expect(pc.stop).not.toHaveBeenCalled();
  });

  it('redeploy hot path: a null applyOverlay is not a failure — restarts run and the run passes', async () => {
    const { svc, pc, rendered } = makeService([proc({ name: 'hub-api' }), proc({ name: 'spoke' })]);
    vi.spyOn(rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(rendered, 'catalog').mockResolvedValue(catalogOf({ 'hub-api': 'hub', spoke: 'spoke' }));

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(run.status).toBe('passed');
    expect(pc.restartAndWait).toHaveBeenCalledWith('hub-api');
    expect(pc.restartAndWait).toHaveBeenCalledWith('spoke');
  });

  it('reloadGroup: a null applyOverlay is not a failure — the group restarts and the run passes', async () => {
    const { svc, pc, rendered } = makeService([proc({ name: 'spoke' }), proc({ name: 'hub-api' })]);
    vi.spyOn(rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(rendered, 'catalog').mockResolvedValue(catalogOf({ 'hub-api': 'hub', spoke: 'spoke' }));

    const run = svc.reloadGroup('spoke');
    await new Promise((r) => setTimeout(r, 10));

    expect(run.status).toBe('passed');
    expect(pc.restartAndWait).toHaveBeenCalledWith('spoke');
    expect(pc.restartAndWait).not.toHaveBeenCalledWith('hub-api');
  });

  it('reloadGroup tells the overlay which group it restarted, so the pending row clears', async () => {
    const { svc, rendered, overlay } = makeService([proc({ name: 'spoke' }), proc({ name: 'hub-api' })]);
    vi.spyOn(rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(rendered, 'catalog').mockResolvedValue(catalogOf({ 'hub-api': 'hub', spoke: 'spoke' }));
    const recorded = vi.spyOn(overlay, 'recordApplied');
    const before = { 'stackDefaults.hub.LOG_LEVEL': 'warn' };
    vi.spyOn(overlay, 'overlayEntries').mockReturnValueOnce(before).mockReturnValue({});

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 10));

    expect(run.status).toBe('passed');
    expect(recorded).toHaveBeenCalledWith(APPLY_SATISFIES['reload-hub'], run.runId, before);
  });

  it('reloadGroup names the spoke class for a spoke reload', async () => {
    const { svc, rendered, overlay } = makeService([proc({ name: 'spoke' }), proc({ name: 'hub-api' })]);
    vi.spyOn(rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(rendered, 'catalog').mockResolvedValue(catalogOf({ 'hub-api': 'hub', spoke: 'spoke' }));
    const recorded = vi.spyOn(overlay, 'recordApplied');

    const run = svc.reloadGroup('spoke');
    await new Promise((r) => setTimeout(r, 10));

    expect(recorded).toHaveBeenCalledWith(APPLY_SATISFIES['reload-spoke'], run.runId, expect.any(Object));
  });

  it('reloadGroup clears nothing when the group never came back', async () => {
    const { svc, pc, rendered, overlay } = makeService([proc({ name: 'hub-api' })]);
    vi.spyOn(rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(rendered, 'catalog').mockResolvedValue(catalogOf({ 'hub-api': 'hub' }));
    pc.restartAndWait.mockResolvedValue(false);
    const recorded = vi.spyOn(overlay, 'recordApplied');

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 10));

    expect(run.status).toBe('failed');
    expect(recorded).not.toHaveBeenCalled();
  });

  it('redeploy attempts every service even when one never comes back', async () => {
    const { svc, pc, rendered } = makeService([proc({ name: 'hub-api' }), proc({ name: 'spoke' })]);
    vi.spyOn(rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(rendered, 'catalog').mockResolvedValue(catalogOf({ 'hub-api': 'hub', spoke: 'spoke' }));
    pc.restartAndWait.mockImplementation(async (name: string) => name !== 'spoke');

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(run.status).toBe('failed');
    expect(pc.restartAndWait).toHaveBeenCalledWith('hub-api');
    expect(pc.restartAndWait).toHaveBeenCalledWith('spoke');
  });

  it('redeploy names the service that did not restart, not just the count', async () => {
    const { svc, pc, rendered, runner } = makeService([proc({ name: 'hub-api' }), proc({ name: 'spoke' })]);
    vi.spyOn(rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(rendered, 'catalog').mockResolvedValue(catalogOf({ 'hub-api': 'hub', spoke: 'spoke' }));
    const emitted: string[] = [];
    vi.spyOn(runner, 'emit').mockImplementation((_run, line: string) => {
      emitted.push(line);
    });
    pc.restartAndWait.mockImplementation(async (name: string) => name !== 'spoke');

    svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(emitted.join('')).toContain('did not restart: spoke');
    expect(emitted.join('')).toContain('hub-api restarted');
  });

  it('redeploy keeps a rejected restart from abandoning its siblings', async () => {
    const { svc, pc, rendered } = makeService([proc({ name: 'hub-api' }), proc({ name: 'spoke' })]);
    vi.spyOn(rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(rendered, 'catalog').mockResolvedValue(catalogOf({ 'hub-api': 'hub', spoke: 'spoke' }));
    pc.restartAndWait.mockImplementation(async (name: string) => {
      if (name === 'spoke') throw new Error('socket hung up');
      return true;
    });

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(run.status).toBe('failed');
    expect(pc.restartAndWait).toHaveBeenCalledWith('hub-api');
  });

  it('reloadGroup fails the run when a group member does not restart', async () => {
    const { svc, pc, rendered } = makeService([proc({ name: 'spoke' })]);
    vi.spyOn(rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(rendered, 'catalog').mockResolvedValue(catalogOf({ spoke: 'spoke' }));
    pc.restartAndWait.mockImplementation(async () => false);

    const run = svc.reloadGroup('spoke');
    await new Promise((r) => setTimeout(r, 10));

    expect(run.status).toBe('failed');
  });

  it('redeploy hot path: overlay apply then rollable roster restart passes', async () => {
    const { svc, pc, rendered } = makeService([proc({ name: 'hub-api' }), proc({ name: 'postgres' })]);
    vi.spyOn(rendered, 'applyOverlay').mockResolvedValue('/repo/cfg.yaml');
    vi.spyOn(rendered, 'catalog').mockResolvedValue(catalogOf({ 'hub-api': 'hub', postgres: 'datastore' }));

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(run.status).toBe('passed');
    expect(pc.restartAndWait).toHaveBeenCalledWith('hub-api');
    expect(pc.restartAndWait).not.toHaveBeenCalledWith('postgres');
  });
});

describe('RedeployService — a pending recreate delegates to StackRestartService', () => {
  const origDevenvRoot = process.env.DEVENV_ROOT;
  beforeEach(() => {
    process.env.DEVENV_ROOT = mkdtempSync(join(tmpdir(), 'lab-rebind-'));
    spawnMock.mockReset();
    withApplied(VM_ONLY);
  });
  afterEach(() => {
    if (origDevenvRoot === undefined) delete process.env.DEVENV_ROOT;
    else process.env.DEVENV_ROOT = origDevenvRoot;
    delete process.env.LOCAL_STATE;
  });

  it('delegates a pending rebind with no wipe, hands the runner what it satisfies and records nothing at launch', async () => {
    const { svc, overlay, stackRestart } = makeService([]);
    vi.spyOn(overlay, 'pendingClasses').mockReturnValue(['reload-hub', 'rebind-recreate']);
    const captured = { 'hub.watch': 'false' };
    vi.spyOn(overlay, 'overlayEntries').mockReturnValue(captured);
    const recorded = vi.spyOn(overlay, 'recordApplied');
    const detach = vi.spyOn(stackRestart, 'restartStackDetached').mockResolvedValue();

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(detach).toHaveBeenCalledWith(run, expect.objectContaining({ reason: 'rebind-recreate pending' }));
    expect(detach.mock.calls[0][1].wipe).toBeUndefined();
    expect(detach.mock.calls[0][1].applies).toEqual({ classes: APPLY_SATISFIES['rebind-recreate'], captured });
    expect(spawnMock).not.toHaveBeenCalled();
    expect(run.status).toBe('running');
    expect(recorded).not.toHaveBeenCalled();
  });

  it('hands a pending zone roster change to the same recreate', async () => {
    const { svc, overlay, stackRestart, rendered } = makeService([]);
    vi.spyOn(overlay, 'pendingClasses').mockReturnValue(['zone-roster']);
    vi.spyOn(rendered, 'refreshFleetYamlResult').mockResolvedValue({ path: '/state/fleet.yaml' });
    const detach = vi.spyOn(stackRestart, 'restartStackDetached').mockResolvedValue();

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(detach.mock.calls[0][1].applies?.classes).toEqual(expect.arrayContaining(['zone-roster', 'zone-seed']));
    expect(run.status).toBe('running');
  });

  it('forwards the reslot wipe when the pinned slot differs from the slot the registry holds', async () => {
    const { svc, overlay, stackRestart } = makeService([], registryHolding(2));
    vi.spyOn(overlay, 'pendingClasses').mockReturnValue(['rebind-recreate', 'reslot']);
    vi.spyOn(overlay, 'overlayEntries').mockReturnValue({ 'stack.slot': '4' });
    const detach = vi.spyOn(stackRestart, 'restartStackDetached').mockResolvedValue();

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(detach).toHaveBeenCalledWith(
      run,
      expect.objectContaining({ reason: 'rebind-recreate + reslot pending', wipe: 'stack-reslot' }),
    );
    expect(run.status).toBe('running');
  });

  it('records a pinned slot the registry already holds and recreates without the reslot wipe', async () => {
    const { svc, overlay, stackRestart } = makeService([], registryHolding(2));
    vi.spyOn(overlay, 'pendingClasses').mockReturnValue(['rebind-recreate', 'reslot']);
    const captured = { 'stack.slot': '2' };
    vi.spyOn(overlay, 'overlayEntries').mockReturnValue(captured);
    const recorded = vi.spyOn(overlay, 'recordApplied');
    const detach = vi.spyOn(stackRestart, 'restartStackDetached').mockResolvedValue();

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(recorded).toHaveBeenCalledWith(['reslot'], run.runId, captured);
    expect(detach).toHaveBeenCalledWith(run, expect.objectContaining({ reason: 'rebind-recreate pending' }));
    expect(detach.mock.calls[0][1].wipe).toBeUndefined();
    expect(run.status).toBe('running');
  });

  it('takes the plain redeploy when the only recreate pending is a slot the registry already holds', async () => {
    const { svc, overlay, stackRestart, rendered } = makeService([], registryHolding(2));
    vi.spyOn(overlay, 'pendingClasses').mockReturnValue(['reslot']);
    vi.spyOn(overlay, 'overlayEntries').mockReturnValue({ 'stack.slot': '2' });
    vi.spyOn(rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(rendered, 'catalog').mockResolvedValue(new Map());
    const detach = vi.spyOn(stackRestart, 'restartStackDetached').mockResolvedValue();

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(detach).not.toHaveBeenCalled();
    expect(run.status).toBe('passed');
  });

  it('takes the normal path for a missing snapshot and a pinned slot the registry already holds', async () => {
    writeFileSync(join(process.env.DEVENV_ROOT!, 'stack.local.nix'), `{ ... }:\n{\n  stack.slot = ${STACK_SLOT};\n}\n`);
    const { svc, overlay, stackRestart, rendered } = makeService([], registryHolding(STACK_SLOT));
    await overlay.reseed();
    overlay.recordApplied(APPLY_SATISFIES['rebind-recreate'], 'run-0');
    vi.spyOn(rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(rendered, 'catalog').mockResolvedValue(new Map());
    const detach = vi.spyOn(stackRestart, 'restartStackDetached').mockResolvedValue();

    expect(overlay.overlayEntries()['stack.slot']).toBe(String(STACK_SLOT));
    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(detach).not.toHaveBeenCalled();
    expect(overlay.pendingClasses()).not.toContain('reslot');
    expect(run.status).toBe('passed');
  });

  it('restages the fleet file before a zone roster recreate, so the seed tasks read the new roster', async () => {
    const { svc, overlay, stackRestart, rendered } = makeService([]);
    vi.spyOn(overlay, 'pendingClasses').mockReturnValue(['zone-roster']);
    const staged = join(mkdtempSync(join(tmpdir(), 'lab-fleet-')), 'fleet.yaml');
    writeFileSync(staged, 'zones: [sim-zone]\n');
    const restage = vi.spyOn(rendered, 'refreshFleetYamlResult').mockImplementation(async () => {
      writeFileSync(staged, 'zones: [sim-zone, edge]\n');
      return { path: staged };
    });
    let seenAtLaunch = '';
    const detach = vi.spyOn(stackRestart, 'restartStackDetached').mockImplementation(async () => {
      seenAtLaunch = readFileSync(staged, 'utf8');
    });

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(restage).toHaveBeenCalledWith();
    expect(restage.mock.invocationCallOrder[0]).toBeLessThan(detach.mock.invocationCallOrder[0]);
    expect(seenAtLaunch).toContain('edge');
    expect(run.status).toBe('running');
  });

  it('aborts a zone roster recreate whose fleet file could not be restaged, and records nothing', async () => {
    const { svc, overlay, stackRestart, rendered } = makeService([]);
    vi.spyOn(overlay, 'pendingClasses').mockReturnValue(['zone-roster']);
    vi.spyOn(rendered, 'refreshFleetYamlResult').mockResolvedValue({ error: 'fleet yaml stage failed' });
    const recorded = vi.spyOn(overlay, 'recordApplied');
    const detach = vi.spyOn(stackRestart, 'restartStackDetached').mockResolvedValue();

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(detach).not.toHaveBeenCalled();
    expect(recorded).not.toHaveBeenCalled();
    expect(run.status).toBe('failed');
  });

  it('names the devenv build failure when the zone-roster restage fails', async () => {
    const { svc, overlay, stackRestart, rendered } = makeService([]);
    vi.spyOn(overlay, 'pendingClasses').mockReturnValue(['zone-roster']);
    vi.spyOn(rendered, 'refreshFleetYamlResult').mockResolvedValue({ error: 'devenv build timed out after 900 s' });
    const detach = vi.spyOn(stackRestart, 'restartStackDetached').mockResolvedValue();

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(run.lines.some((l) => l.includes('rendering the new zone roster'))).toBe(true);
    expect(
      run.lines.some((l) => l.includes('could not restage the fleet file: devenv build timed out after 900 s')),
    ).toBe(true);
    expect(detach).not.toHaveBeenCalled();
    expect(run.status).toBe('failed');
  });

  it('restages the fleet file before a recreate that clears a pending zone index move', async () => {
    const { svc, overlay, stackRestart, rendered } = makeService([]);
    vi.spyOn(overlay, 'pendingClasses').mockReturnValue(['rebind-recreate', 'zone-seed']);
    const restage = vi.spyOn(rendered, 'refreshFleetYamlResult').mockResolvedValue({ path: '/state/fleet.yaml' });
    const detach = vi.spyOn(stackRestart, 'restartStackDetached').mockResolvedValue();

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(restage).toHaveBeenCalledWith();
    expect(restage.mock.invocationCallOrder[0]).toBeLessThan(detach.mock.invocationCallOrder[0]);
    expect(run.status).toBe('running');
  });

  it('aborts a recreate that would clear a pending zone index move when the fleet file cannot be restaged', async () => {
    const { svc, overlay, stackRestart, rendered } = makeService([]);
    vi.spyOn(overlay, 'pendingClasses').mockReturnValue(['rebind-recreate', 'zone-seed']);
    vi.spyOn(rendered, 'refreshFleetYamlResult').mockResolvedValue({ error: 'fleet yaml stage failed' });
    const recorded = vi.spyOn(overlay, 'recordApplied');
    const detach = vi.spyOn(stackRestart, 'restartStackDetached').mockResolvedValue();

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(detach).not.toHaveBeenCalled();
    expect(recorded).not.toHaveBeenCalled();
    expect(run.status).toBe('failed');
  });

  it('leaves the staged fleet file alone on a recreate that changes no zone', async () => {
    const { svc, overlay, stackRestart, rendered } = makeService([]);
    vi.spyOn(overlay, 'pendingClasses').mockReturnValue(['rebind-recreate']);
    const restage = vi.spyOn(rendered, 'refreshFleetYamlResult').mockResolvedValue({ path: '/state/fleet.yaml' });
    vi.spyOn(stackRestart, 'restartStackDetached').mockResolvedValue();

    svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(restage).not.toHaveBeenCalled();
  });

  it('records nothing and does not re-finalize when the service refuses', async () => {
    const { svc, overlay, stackRestart, runner } = makeService([]);
    vi.spyOn(overlay, 'pendingClasses').mockReturnValue(['rebind-recreate']);
    const recorded = vi.spyOn(overlay, 'recordApplied');
    vi.spyOn(stackRestart, 'restartStackDetached').mockImplementation(async (r) => {
      runner.emit(r, 'refused\n');
      runner.finalize(r, 1);
    });

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(run.status).toBe('failed');
    expect(recorded).not.toHaveBeenCalled();
  });

  it('takes the plain redeploy when nothing pending needs a recreate', async () => {
    const { svc, overlay, stackRestart, rendered } = makeService([]);
    vi.spyOn(overlay, 'pendingClasses').mockReturnValue(['reload-hub', 'redeploy']);
    vi.spyOn(rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(rendered, 'catalog').mockResolvedValue(new Map());
    const recorded = vi.spyOn(overlay, 'recordApplied');
    const detach = vi.spyOn(stackRestart, 'restartStackDetached').mockResolvedValue();
    const before = { 'spoke.watch': 'false' };
    vi.spyOn(overlay, 'overlayEntries').mockReturnValueOnce(before).mockReturnValue({});

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 10));

    expect(detach).not.toHaveBeenCalled();
    expect(run.status).toBe('passed');
    expect(recorded).toHaveBeenCalledWith(APPLY_SATISFIES.redeploy, run.runId, before);
  });
});

describe('RedeployService — run bookkeeping', () => {
  beforeEach(() => {
    withApplied(VM_ONLY);
  });
  afterEach(() => {
    delete process.env.LOCAL_STATE;
  });

  it('registers stack-section runs with redeploy and reload op ids', async () => {
    const { svc, rendered, runner } = makeService([]);
    vi.spyOn(rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(rendered, 'catalog').mockResolvedValue(new Map());

    svc.redeploy();
    svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 10));

    const opIds = runner.list('stack').map((r) => r.opId);
    expect(opIds).toContain('redeploy');
    expect(opIds).toContain('reload-hub');
  });

  it('a force-finalized (cancelled) run stops at the next phase boundary', async () => {
    const { svc, pc, rendered, runner } = makeService([proc({ name: 'hub-api' })]);
    let release: (v: string | null) => void = () => undefined;
    vi.spyOn(rendered, 'applyOverlay').mockReturnValue(new Promise((r) => (release = r)));

    const run = svc.redeploy();
    run.cancelled = true;
    runner.finalize(run, null);
    release(null);
    await new Promise((r) => setTimeout(r, 10));

    expect(run.status).toBe('cancelled');
    expect(pc.restart).not.toHaveBeenCalled();
    expect(pc.restartAndWait).not.toHaveBeenCalled();
  });
});

describe('RedeployService.reloadGroup — apply blast radius', () => {
  const RENDERED_HASH = '1111111111111111111111111111111a';
  const LIVE_HASH = '2222222222222222222222222222222b';
  const cmd = (hash: string, name: string): string =>
    `exec /nix/store/zzz-devenv-tasks/bin/devenv-tasks run --task-file /nix/store/${hash}-tasks.json ${name}`;

  const live: Record<string, PcProcessConfig> = {
    'hub-api': { command: cmd(LIVE_HASH, 'hub-api'), environment: ['HUB_PORT=3000'], dependsOn: {}, namespace: 'hub' },
    redis: {
      command: cmd(LIVE_HASH, 'redis'),
      environment: ['REDIS_PORT=6379'],
      dependsOn: {},
      namespace: 'datastore',
    },
    lab: { command: cmd(LIVE_HASH, 'lab'), environment: ['LAB_PORT=3002'], dependsOn: {}, namespace: 'control' },
    'lab-web': {
      command: cmd(LIVE_HASH, 'lab-web'),
      environment: ['LAB_WEB_PORT=5175'],
      dependsOn: {},
      namespace: 'control',
    },
  };

  const writeCfg = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'lab-reload-'));
    const cfgPath = join(dir, 'process-compose.yaml');
    const lines = ['processes:'];
    for (const [name, spec] of Object.entries(live)) {
      lines.push(
        `  ${name}:`,
        `    namespace: ${spec.namespace}`,
        `    command: ${cmd(RENDERED_HASH, name)}`,
        '    environment:',
        `      - ${(spec.environment ?? [])[0]?.split('=')[0]}=9999`,
      );
    }
    writeFileSync(cfgPath, `${lines.join('\n')}\n`);
    return cfgPath;
  };

  beforeEach(() => {
    withApplied(VM_ONLY);
  });
  afterEach(() => {
    delete process.env.LOCAL_STATE;
  });

  const setup = () => {
    const made = makeService(Object.keys(live).map((name) => proc({ name, status: 'Running', is_ready: 'Ready' })));
    made.pc.processInfo.mockImplementation(async (name: string) => live[name]);
    vi.spyOn(made.overlay, 'planes').mockReturnValue(VM_ONLY);
    vi.spyOn(made.rendered, 'renderedConfigPath').mockResolvedValue(writeCfg());
    return made;
  };

  const submittedProcs = (path: unknown): Record<string, Record<string, unknown>> => {
    if (typeof path !== 'string') throw new Error('projectUpdate was not called with a path');
    const doc = loadYaml(readFileSync(path, 'utf8'));
    if (!doc || typeof doc !== 'object' || !('processes' in doc)) throw new Error('submitted config has no processes');
    return JSON.parse(JSON.stringify(doc.processes));
  };

  it('submits a config whose control-namespace specs match what is running', async () => {
    const { svc, pc } = setup();

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 20));

    expect(run.status).toBe('passed');
    const procs = submittedProcs(pc.projectUpdate.mock.calls.at(0)?.at(0));
    for (const name of ['lab', 'lab-web']) {
      expect(procs[name].command).toBe(live[name].command);
      expect(procs[name].environment).toEqual(live[name].environment);
    }
  });

  it('fails the reload and names the control process the daemon recreated anyway', async () => {
    const { svc, pc } = setup();
    pc.projectUpdate.mockResolvedValue({ updated: ['hub-api', 'lab'], added: [], removed: [] });

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 20));

    expect(run.status).toBe('failed');
    expect(run.lines.join('')).toContain('control process lab was recreated');
    expect(pc.restartAndWait).not.toHaveBeenCalled();
  });

  it('stamps the run as expecting a restart before process-compose sees the config', async () => {
    const { svc, pc, runner } = setup();
    const expect_ = vi.spyOn(runner, 'expectRestart');

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 20));

    expect(expect_).toHaveBeenCalledWith(run);
    expect(expect_.mock.invocationCallOrder[0]).toBeLessThan(pc.projectUpdate.mock.invocationCallOrder[0]);
  });

  it('leaves the datastore namespace running its own spec and restarts only the hub group', async () => {
    const { svc, pc } = setup();

    svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 20));

    const procs = submittedProcs(pc.projectUpdate.mock.calls.at(0)?.at(0));
    expect(procs.redis.command).toBe(live.redis.command);
    expect(procs['hub-api'].command).toBe(cmd(RENDERED_HASH, 'hub-api'));
    expect(pc.restartAndWait.mock.calls.map(([name]) => name)).toEqual(['hub-api']);
  });
});

describe('RedeployService — the reload restarts its group in dependency order', () => {
  const hubGroup = () => [
    proc({ name: 'hub-api' }),
    proc({ name: 'hub-admin' }),
    proc({ name: 'hub-web' }),
    proc({ name: 'hub-web-admin' }),
  ];
  const hubCatalog = () =>
    catalogOf({ 'hub-api': 'hub', 'hub-admin': 'hub', 'hub-web': 'hub', 'hub-web-admin': 'hub' });
  const hubGraph = () => ({
    'hub-web': ['hub-api'],
    'hub-admin': ['hub-api'],
    'hub-web-admin': ['hub-admin'],
    'hub-api': ['redis'],
  });

  const traced = (procs: PcProcess[], graph: Record<string, string[]>) => {
    const made = makeService(procs);
    vi.spyOn(made.rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(made.rendered, 'catalog').mockResolvedValue(hubCatalog());
    vi.spyOn(made.rendered, 'dependsGraph').mockResolvedValue(graph);
    const order: string[] = [];
    made.pc.restartAndWait.mockImplementation(async (name: string) => {
      order.push(`restart ${name}`);
      return true;
    });
    made.pc.waitUntilDepReady.mockImplementation(async (name: string) => {
      order.push(`ready ${name}`);
      return true;
    });
    return { ...made, order };
  };

  it('holds a dependent until its in-group dependency reports ready', async () => {
    const { svc, order } = traced(hubGroup(), hubGraph());

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 20));

    expect(run.status).toBe('passed');
    expect(order.indexOf('ready hub-api')).toBeLessThan(order.indexOf('restart hub-admin'));
    expect(order.indexOf('ready hub-api')).toBeLessThan(order.indexOf('restart hub-web'));
    expect(order.indexOf('ready hub-admin')).toBeLessThan(order.indexOf('restart hub-web-admin'));
  });

  it('restarts independent siblings in one level rather than serialising them', async () => {
    const { svc, order } = traced(hubGroup(), hubGraph());

    svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 20));

    expect(order.indexOf('restart hub-web')).toBeLessThan(order.indexOf('ready hub-admin'));
  });

  it('never restarts a dependent whose dependency did not come back ready', async () => {
    const { svc, pc, order } = traced(hubGroup(), hubGraph());
    pc.waitUntilDepReady.mockImplementation(async (name: string) => {
      order.push(`ready ${name}`);
      return name !== 'hub-api';
    });

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 20));

    expect(run.status).toBe('failed');
    expect(order).toEqual(['restart hub-api', 'ready hub-api']);
    expect(pc.restartAndWait).not.toHaveBeenCalledWith('hub-admin');
  });

  it('still restarts a later-level service whose own dependency came back', async () => {
    const procs = [proc({ name: 'hub-api' }), proc({ name: 'hub-admin' }), proc({ name: 'hub-web-admin' })];
    const made = makeService(procs);
    vi.spyOn(made.rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(made.rendered, 'catalog').mockResolvedValue(
      catalogOf({ 'hub-api': 'hub', 'hub-admin': 'hub', 'hub-web-admin': 'hub' }),
    );
    vi.spyOn(made.rendered, 'dependsGraph').mockResolvedValue({ 'hub-web-admin': ['hub-admin'] });
    made.pc.restartAndWait.mockResolvedValue(true);
    made.pc.waitUntilDepReady.mockImplementation(async (name: string) => name !== 'hub-api');

    const run = made.svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 20));

    expect(run.status).toBe('failed');
    expect(made.pc.restartAndWait).toHaveBeenCalledWith('hub-web-admin');
  });

  it('reports a service held back by a failed dependency as skipped, not as a failed restart', async () => {
    const { svc, pc, runner } = traced(hubGroup(), hubGraph());
    pc.waitUntilDepReady.mockImplementation(async (name: string) => name !== 'hub-api');
    const emitted: string[] = [];
    vi.spyOn(runner, 'emit').mockImplementation((_run, line: string) => {
      emitted.push(line);
    });

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 20));

    const log = emitted.join('');
    expect(run.status).toBe('failed');
    expect(log).toContain('hub-admin skipped — a dependency did not come back');
    expect(log).not.toContain('hub-admin did not restart');
    expect(log).toContain('skipped after a dependency failed: ');
    expect(log).toContain('did not restart: hub-api');
  });

  it('names a probe that never passed instead of failing with an empty diagnostic', async () => {
    const { svc, pc, runner } = traced(
      [proc({ name: 'hub-api', status: 'Running', is_ready: '-', has_ready_probe: true })],
      {},
    );
    pc.waitUntilDepReady.mockResolvedValue(false);
    const emitted: string[] = [];
    vi.spyOn(runner, 'emit').mockImplementation((_run, line: string) => {
      emitted.push(line);
    });

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 30));

    expect(run.status).toBe('failed');
    expect(emitted.join('')).toContain('hub-api is Running but its readiness probe has not passed');
  });

  it('hands a wedged service to the reconcile ladder and passes when it comes back', async () => {
    const procs = [proc({ name: 'hub-api', status: 'Skipped', is_ready: '-' })];
    const { svc, pc, runner } = traced(procs, {});
    pc.waitUntilDepReady.mockResolvedValue(false);
    const emitted: string[] = [];
    vi.spyOn(runner, 'emit').mockImplementation((_run, line: string) => {
      emitted.push(line);
    });
    const spawn = vi.spyOn(runner, 'spawn').mockImplementation(async () => {
      procs[0].status = 'Running';
      procs[0].is_ready = 'Ready';
      return 0;
    });

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 40));

    expect(spawn).toHaveBeenCalledWith(expect.anything(), 'stack-reconcile', []);
    expect(emitted.join('')).toContain('recovered hub-api');
    expect(run.status).toBe('passed');
  });

  it('passes when the reconcile exits non-zero but the services come back', async () => {
    const procs = [proc({ name: 'hub-api', status: 'Skipped', is_ready: '-' })];
    const { svc, pc, runner } = traced(procs, {});
    pc.waitUntilDepReady.mockResolvedValue(false);
    const emitted: string[] = [];
    vi.spyOn(runner, 'emit').mockImplementation((_run, line: string) => {
      emitted.push(line);
    });
    vi.spyOn(runner, 'spawn').mockImplementation(async () => {
      procs[0].status = 'Running';
      procs[0].is_ready = 'Ready';
      return 1;
    });

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 40));

    expect(run.status).toBe('passed');
    expect(emitted.join('')).toContain('reconcile exited 1');
    expect(emitted.join('')).toContain('recovered hub-api');
  });

  it('still fails when the reconcile ladder does not bring the wedged service back', async () => {
    const procs = [proc({ name: 'hub-api', status: 'Skipped', is_ready: '-' })];
    const { svc, pc, runner } = traced(procs, {});
    pc.waitUntilDepReady.mockResolvedValue(false);
    const emitted: string[] = [];
    vi.spyOn(runner, 'emit').mockImplementation((_run, line: string) => {
      emitted.push(line);
    });
    vi.spyOn(runner, 'spawn').mockResolvedValue(0);

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 40));

    expect(run.status).toBe('failed');
    expect(emitted.join('')).toContain('did not restart: hub-api');
    expect(emitted.join('')).not.toContain('recovered');
  });

  it('does not reconcile when nothing the restart reported is actually down', async () => {
    const { svc, pc, runner } = traced([proc({ name: 'hub-api' })], {});
    pc.waitUntilDepReady.mockResolvedValue(false);
    const spawn = vi.spyOn(runner, 'spawn').mockResolvedValue(0);

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 40));

    expect(spawn).not.toHaveBeenCalled();
    expect(run.status).toBe('failed');
  });

  it('treats a restarted-but-never-ready service as failed, not restarted', async () => {
    const { svc, pc, runner } = traced([proc({ name: 'hub-api' })], {});
    pc.waitUntilDepReady.mockResolvedValue(false);
    const emitted: string[] = [];
    vi.spyOn(runner, 'emit').mockImplementation((_run, line: string) => {
      emitted.push(line);
    });

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 20));

    expect(run.status).toBe('failed');
    expect(emitted.join('')).toContain('did not restart: hub-api');
  });

  it('ignores a dependency outside the group when ordering the restart', async () => {
    const { svc, order } = traced([proc({ name: 'hub-api' })], hubGraph());

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 20));

    expect(run.status).toBe('passed');
    expect(order).toEqual(['restart hub-api', 'ready hub-api']);
  });
});

describe('RedeployService — a run is judged on the state it leaves behind', () => {
  const emitting = (procs: PcProcess[], graph: Record<string, string[]> = {}) => {
    const made = makeService(procs);
    vi.spyOn(made.rendered, 'applyOverlay').mockResolvedValue(null);
    vi.spyOn(made.rendered, 'catalog').mockResolvedValue(
      catalogOf(Object.fromEntries(procs.map((p) => [p.name, p.name === 'redis' ? 'datastore' : 'hub']))),
    );
    vi.spyOn(made.rendered, 'dependsGraph').mockResolvedValue(graph);
    const emitted: string[] = [];
    vi.spyOn(made.runner, 'emit').mockImplementation((_run, line: string) => {
      emitted.push(line);
    });
    return { ...made, emitted };
  };

  it('fails a reload whose every restart call succeeded but left the group Skipped', async () => {
    const { svc, pc, emitted } = emitting([
      proc({ name: 'hub-api', status: 'Skipped', is_ready: '-' }),
      proc({ name: 'hub-web', status: 'Skipped', is_ready: '-' }),
    ]);

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 20));

    expect(pc.restartAndWait).toHaveBeenCalledWith('hub-api');
    expect(run.status).toBe('failed');
    expect(emitted.join('')).toContain('down after the restart: hub-api, hub-web');
  });

  it('names the out-of-scope dependency and points at Redeploy for a hub-api left Skipped', async () => {
    const { svc, emitted } = emitting([proc({ name: 'hub-api', status: 'Skipped', is_ready: '-' })], {
      'hub-api': ['redis'],
    });

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 20));

    expect(run.status).toBe('failed');
    expect(emitted.join('')).toContain('hub-api is Skipped — only restarting redis clears that');
    expect(emitted.join('')).toContain('run Redeploy');
  });

  it('does not blame an out-of-scope dependency when the culprit is inside the group', async () => {
    const { svc, emitted } = emitting(
      [proc({ name: 'hub-api', status: 'Running', is_ready: 'Ready' }), proc({ name: 'hub-web', status: 'Skipped' })],
      { 'hub-web': ['hub-api'] },
    );

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 20));

    expect(run.status).toBe('failed');
    expect(emitted.join('')).toContain('hub-web is Skipped');
    expect(emitted.join('')).not.toContain('run Redeploy');
  });

  it('reports a non-Skipped straggler by the status it actually holds', async () => {
    const { svc, emitted } = emitting([proc({ name: 'hub-api', status: 'Error', is_ready: '-' })]);

    const run = svc.reloadGroup('hub');
    await new Promise((r) => setTimeout(r, 20));

    expect(run.status).toBe('failed');
    expect(emitted.join('')).toContain('hub-api is Error');
  });

  it('points a redeploy at Services, never back at Redeploy, for a service left Skipped', async () => {
    const { svc, emitted } = emitting(
      [
        proc({ name: 'hub-api', status: 'Skipped', is_ready: '-' }),
        proc({ name: 'redis', status: 'Running', is_ready: 'Ready' }),
      ],
      { 'hub-api': ['redis'] },
    );

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 20));

    expect(run.status).toBe('failed');
    expect(emitted.join('')).toContain(
      'hub-api is Skipped — only restarting redis clears that, and Redeploy does not restart them',
    );
    expect(emitted.join('')).not.toContain('run Redeploy');
  });

  it('hands a wedged service to the reconcile ladder on the redeploy path too', async () => {
    const procs = [proc({ name: 'hub-api', status: 'Skipped', is_ready: '-' })];
    const { svc, pc, runner, emitted } = emitting(procs);
    pc.restartAndWait.mockResolvedValue(false);
    const spawn = vi.spyOn(runner, 'spawn').mockImplementation(async () => {
      procs[0].status = 'Running';
      procs[0].is_ready = 'Ready';
      return 0;
    });

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 40));

    expect(spawn).toHaveBeenCalledWith(expect.anything(), 'stack-reconcile', []);
    expect(emitted.join('')).toContain('recovered hub-api');
    expect(run.status).toBe('passed');
  });

  it('waits out a Running service whose probe has not landed before calling it down', async () => {
    const procs = [proc({ name: 'hub-api', status: 'Running', is_ready: 'Not Ready', has_ready_probe: true })];
    const { svc, pc } = emitting(procs);
    pc.waitUntilDepReady.mockResolvedValueOnce(true).mockImplementation(async () => {
      procs[0].is_ready = 'Ready';
      return true;
    });

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 40));

    expect(pc.waitUntilDepReady).toHaveBeenCalledTimes(2);
    expect(run.status).toBe('passed');
  });

  it('stamps a redeploy as expecting a restart before it applies the overlay', async () => {
    const { svc, rendered, runner } = emitting([proc({ name: 'hub-api', status: 'Running', is_ready: 'Ready' })]);
    const stamped = vi.spyOn(runner, 'expectRestart');
    const stampedFirst: boolean[] = [];
    vi.mocked(rendered.applyOverlay).mockImplementation(async () => {
      stampedFirst.push(stamped.mock.calls.length > 0);
      return null;
    });

    svc.redeploy();
    await new Promise((r) => setTimeout(r, 20));

    expect(stampedFirst).toEqual([true]);
  });

  it('fails a redeploy that leaves a rollable service down', async () => {
    const { svc, overlay, emitted } = emitting([
      proc({ name: 'hub-api', status: 'Skipped', is_ready: '-' }),
      proc({ name: 'redis', status: 'Running', is_ready: 'Ready' }),
    ]);
    const recorded = vi.spyOn(overlay, 'recordApplied');

    const run = svc.redeploy();
    await new Promise((r) => setTimeout(r, 20));

    expect(run.status).toBe('failed');
    expect(emitted.join('')).toContain('down after the restart: hub-api');
    expect(recorded).not.toHaveBeenCalled();
  });
});
