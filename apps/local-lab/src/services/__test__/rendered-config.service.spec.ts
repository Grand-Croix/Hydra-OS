import { dump as dumpYaml, load as loadYaml } from 'js-yaml';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { APPLY_SCOPE_ALL, applyScopeNamespaces } from '../apply-scope';
import type { PcProcessConfig, ProcessComposeClient, ProjectUpdate } from '../process-compose.client';
import { featuresFromEnv, RenderedConfigService } from '../rendered-config.service';
import { scratchTmpDir, useScratchState } from './isolated-state';

function makeService() {
  const pc = {
    listAll: vi.fn(async () => []),
    projectUpdate: vi.fn(async () => ({ updated: [], added: [], removed: [] })),
  };
  const svc = new RenderedConfigService(pc as unknown as ProcessComposeClient);
  return { svc, pc };
}

describe('RenderedConfigService.dependsGraph — failure caching + dedup', () => {
  it('does not rebuild within the cooldown after a failure', async () => {
    const { svc } = makeService();
    const build = vi.spyOn(svc, 'renderedConfigPath').mockRejectedValue(new Error('no devenv'));

    expect(await svc.dependsGraph()).toEqual({});
    expect(await svc.dependsGraph()).toEqual({});
    expect(await svc.dependsGraph()).toEqual({});

    expect(build).toHaveBeenCalledTimes(1);
  });

  it('shares a single build across concurrent callers', async () => {
    const { svc } = makeService();
    let release!: (path: string) => void;
    const build = vi.spyOn(svc, 'renderedConfigPath').mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
        }),
    );

    const all = Promise.all([svc.dependsGraph(), svc.dependsGraph(), svc.dependsGraph()]);
    release('/nonexistent/process-compose.yaml');
    await all;

    expect(build).toHaveBeenCalledTimes(1);
  });

  it('retries after the cooldown elapses', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const { svc } = makeService();
    const build = vi.spyOn(svc, 'renderedConfigPath').mockRejectedValue(new Error('no devenv'));

    await svc.dependsGraph();
    expect(build).toHaveBeenCalledTimes(1);

    vi.setSystemTime(31_000);
    await svc.dependsGraph();
    expect(build).toHaveBeenCalledTimes(2);

    vi.useRealTimers();
  });

  it('discards a graph from a build that straddled an applyOverlay', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lab-deps-'));
    const stalePath = join(dir, 'stale.yaml');
    const freshPath = join(dir, 'fresh.yaml');
    const throwaway = join(dir, 'cfg.yaml');
    writeFileSync(stalePath, 'processes:\n  a:\n    depends_on:\n      b: {}\n');
    writeFileSync(freshPath, 'processes:\n  a:\n    depends_on:\n      c: {}\n');
    writeFileSync(throwaway, 'processes: {}\n');

    const { svc } = makeService();
    let releaseStale!: (path: string) => void;
    const build = vi
      .spyOn(svc, 'renderedConfigPath')
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            releaseStale = resolve;
          }),
      )
      .mockImplementationOnce(async () => throwaway)
      .mockImplementationOnce(async () => freshPath);

    const poll = svc.dependsGraph();
    await svc.applyOverlay();
    releaseStale(stalePath);
    await poll;

    expect(await svc.dependsGraph()).toEqual({ a: ['c'] });
    expect(build).toHaveBeenCalledTimes(3);
  });
});

describe('RenderedConfigService.catalog — failure handling', () => {
  it('throws on read failure and negatively-caches (no rebuild within the cooldown)', async () => {
    const { svc } = makeService();
    const build = vi.spyOn(svc, 'renderedConfigPath').mockRejectedValue(new Error('no devenv'));

    await expect(svc.catalog()).rejects.toThrow();
    await expect(svc.catalog()).rejects.toThrow();

    expect(build).toHaveBeenCalledTimes(1);
  });

  it('catalogOrEmpty degrades to an empty map (no throw) for the render paths', async () => {
    const { svc } = makeService();
    vi.spyOn(svc, 'renderedConfigPath').mockRejectedValue(new Error('no devenv'));

    await expect(svc.catalogOrEmpty()).resolves.toEqual(new Map());
  });
});

describe('RenderedConfigService.buildRenderedConfig — W2 forced render bypasses cache + in-flight', () => {
  type Internals = {
    loadRenderedConfigPath(opts?: { refreshEvalCache?: boolean }): Promise<string>;
    renderedConfigPath(): Promise<string>;
  };

  it('passes refreshEvalCache and bypasses the cached rendered-config path', async () => {
    const { svc } = makeService();
    const t = svc as unknown as Internals;
    const load = vi.spyOn(t, 'loadRenderedConfigPath').mockResolvedValue('/nix/store/stale-cached');
    await t.renderedConfigPath();

    load.mockResolvedValue('/nix/store/fresh-forced');
    const path = await svc.buildRenderedConfig({ refreshEvalCache: true });

    expect(path).toBe('/nix/store/fresh-forced');
    expect(load).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenLastCalledWith({ refreshEvalCache: true });
    await expect(t.renderedConfigPath()).resolves.toBe('/nix/store/fresh-forced');
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('RenderedConfigService.applyOverlay — scoped blast radius', () => {
  const stateDir = useScratchState();

  const RENDERED_HASH = '1111111111111111111111111111111a';
  const LIVE_HASH = '2222222222222222222222222222222b';
  const STALE_HASH = '3333333333333333333333333333333c';
  const cmd = (hash: string, name: string): string =>
    `exec /nix/store/zzz-devenv-tasks/bin/devenv-tasks run --task-file /nix/store/${hash}-tasks.json ${name}`;

  const live: Record<string, PcProcessConfig> = {
    'hub-api': {
      command: cmd(LIVE_HASH, 'hub-api'),
      environment: ['HUB_PORT=3000'],
      dependsOn: { redis: { condition: 'process_healthy' } },
      namespace: 'hub',
    },
    redis: {
      command: cmd(LIVE_HASH, 'redis'),
      environment: ['REDIS_PORT=6379'],
      dependsOn: {},
      namespace: 'datastore',
    },
    lab: { command: cmd(LIVE_HASH, 'lab'), environment: ['LAB_PORT=3002'], dependsOn: {}, namespace: 'control' },
  };

  const procBlocks: Record<string, string[]> = {
    'hub-api': [
      '  hub-api:',
      '    namespace: hub',
      `    command: ${cmd(RENDERED_HASH, 'hub-api')}`,
      '    environment:',
      '      - HUB_PORT=3010',
      '    depends_on:',
      '      redis:',
      '        condition: process_healthy',
    ],
    redis: [
      '  redis:',
      '    namespace: datastore',
      `    command: ${cmd(RENDERED_HASH, 'redis')}`,
      '    environment:',
      '      - REDIS_PORT=6380',
    ],
    lab: [
      '  lab:',
      '    namespace: control',
      `    command: ${cmd(RENDERED_HASH, 'lab')}`,
      '    environment:',
      '      - LAB_PORT=3012',
    ],
  };

  const writeCfg = (omit: string[] = [], projectEnv: string[] = []): string => {
    const dir = mkdtempSync(join(tmpdir(), 'lab-scope-'));
    const cfgPath = join(dir, 'process-compose.yaml');
    const body = Object.entries(procBlocks)
      .filter(([name]) => !omit.includes(name))
      .flatMap(([, lines]) => lines);
    const header = projectEnv.length > 0 ? ['environment:', ...projectEnv.map((e) => `  - ${e}`)] : [];
    writeFileSync(cfgPath, [...header, 'processes:', ...body, ''].join('\n'));
    return cfgPath;
  };

  const bringUpOf = (running: Record<string, PcProcessConfig>): Record<string, Record<string, unknown>> =>
    Object.fromEntries(
      Object.entries(running).map(([name, info]) => [
        name,
        {
          command: info.command,
          environment: info.environment ?? [],
          namespace: info.namespace,
          depends_on: info.dependsOn ?? {},
        },
      ]),
    );

  const writeBringUp = (processes: Record<string, Record<string, unknown>>, projectEnv: string[] = []): string => {
    const path = join(mkdtempSync(join(tmpdir(), 'lab-bringup-')), 'process-compose.yaml');
    writeFileSync(path, dumpYaml(projectEnv.length > 0 ? { environment: projectEnv, processes } : { processes }));
    return path;
  };

  type World = {
    running: Record<string, PcProcessConfig>;
    bringUp: Record<string, Record<string, unknown>>;
    projectEnv?: string[];
    started?: number | null;
  };

  const underProjectEnv = (projectEnv: string[]): World => ({
    running: Object.fromEntries(
      Object.entries(live).map(([name, info]) => [
        name,
        { ...info, environment: [...projectEnv, ...(info.environment ?? [])] },
      ]),
    ),
    bringUp: bringUpOf(live),
    projectEnv,
  });

  const scopedService = (
    over: Partial<Record<string, () => Promise<PcProcessConfig>>> = {},
    world: World = { running: live, bringUp: bringUpOf(live) },
  ) => {
    const bringUpPath = writeBringUp(world.bringUp, world.projectEnv);
    const pc = {
      listAll: vi.fn(async () => Object.keys(world.running).map((name) => ({ name, status: 'Running' }))),
      processInfo: vi.fn((name: string) => (over[name] ? over[name]!() : Promise.resolve(world.running[name]))),
      projectConfigFiles: vi.fn(async () => [bringUpPath]),
      socketMtimeMs: vi.fn((): number | null => (world.started === undefined ? 0 : world.started)),
      projectUpdate: vi.fn(async (_path: string): Promise<ProjectUpdate> => ({ updated: [], added: [], removed: [] })),
    };
    const svc = new RenderedConfigService(pc as unknown as ProcessComposeClient);
    return { svc, pc };
  };

  const daemonMoved = (update: Partial<ProjectUpdate>) => {
    const { svc, pc } = scopedService();
    pc.projectUpdate.mockResolvedValue({ updated: [], added: [], removed: [], ...update });
    return svc;
  };

  it('fails the apply when process-compose recreated a control process', async () => {
    const svc = daemonMoved({ updated: ['lab'] });

    await expect(svc.applyOverlay(writeCfg(), applyScopeNamespaces('hub'))).rejects.toThrow(
      /control process lab was recreated/,
    );
  });

  it('fails the apply when an out-of-scope process was recreated or removed', async () => {
    await expect(
      daemonMoved({ updated: ['redis'] }).applyOverlay(writeCfg(), applyScopeNamespaces('hub')),
    ).rejects.toThrow(/out-of-scope process redis was recreated/);
    await expect(
      daemonMoved({ removed: ['redis'] }).applyOverlay(writeCfg(), applyScopeNamespaces('hub')),
    ).rejects.toThrow(/out-of-scope process redis was removed/);
  });

  it('passes when only in-scope processes moved, or a process was added', async () => {
    const svc = daemonMoved({ updated: ['hub-api'], added: ['spoke-zone-9'] });

    await expect(svc.applyOverlay(writeCfg(), applyScopeNamespaces('hub'))).resolves.toBe(null);
  });

  it('holds the control namespace even under the widest scope', async () => {
    await expect(
      daemonMoved({ updated: ['hub-api', 'lab'] }).applyOverlay(writeCfg(), APPLY_SCOPE_ALL),
    ).rejects.toThrow(/control process lab was recreated/);
  });

  const submittedPath = (pc: { projectUpdate: { mock: { calls: unknown[][] } } }, i = 0): unknown =>
    pc.projectUpdate.mock.calls[i][0];

  const submitted = (pc: {
    projectUpdate: { mock: { calls: unknown[][] } };
  }): Record<string, Record<string, unknown>> => {
    const path = pc.projectUpdate.mock.calls[0][0];
    if (typeof path !== 'string') throw new Error('projectUpdate was not called with a path');
    const doc = loadYaml(readFileSync(path, 'utf8'));
    if (!doc || typeof doc !== 'object' || !('processes' in doc)) throw new Error('submitted config has no processes');
    const procs = doc.processes;
    if (!procs || typeof procs !== 'object') throw new Error('submitted config has no processes');
    return JSON.parse(JSON.stringify(procs));
  };

  it('submits a process the render adds inside the scope, since an unsupervised one kills nothing', async () => {
    const { svc, pc } = scopedService({ 'hub-api-2': () => Promise.reject(new Error('no such process')) });
    const dir = mkdtempSync(join(tmpdir(), 'lab-scope-'));
    const cfgPath = join(dir, 'process-compose.yaml');
    writeFileSync(
      cfgPath,
      [
        'processes:',
        ...Object.values(procBlocks).flat(),
        '  hub-api-2:',
        '    namespace: hub',
        `    command: ${cmd(RENDERED_HASH, 'hub-api-2')}`,
        '    environment:',
        '      - HUB_PORT=3020',
        '',
      ].join('\n'),
    );

    await svc.applyOverlay(cfgPath, applyScopeNamespaces('hub'));

    expect(submitted(pc)['hub-api-2']).toBeDefined();
  });

  it('submits a process the render adds outside the scope too, since pinning it has no running spec', async () => {
    const { svc, pc } = scopedService({ 'spoke-zone-1': () => Promise.reject(new Error('no such process')) });
    const dir = mkdtempSync(join(tmpdir(), 'lab-scope-'));
    const cfgPath = join(dir, 'process-compose.yaml');
    writeFileSync(
      cfgPath,
      [
        'processes:',
        ...Object.values(procBlocks).flat(),
        '  spoke-zone-1:',
        '    namespace: spoke',
        `    command: ${cmd(RENDERED_HASH, 'spoke-zone-1')}`,
        '    environment:',
        '      - PORT=8001',
        '',
      ].join('\n'),
    );

    await svc.applyOverlay(cfgPath, applyScopeNamespaces('hub'));

    expect(submitted(pc)['spoke-zone-1']).toBeDefined();
  });

  it('serialises concurrent applies so each submits its own pin', async () => {
    const { svc, pc } = scopedService();
    const seen: string[] = [];
    pc.projectUpdate.mockImplementation(async (path: string) => {
      seen.push(readFileSync(path, 'utf8'));
      return { updated: [], added: [], removed: [] };
    });

    await Promise.all([
      svc.applyOverlay(writeCfg(), applyScopeNamespaces('hub')),
      svc.applyOverlay(writeCfg(), applyScopeNamespaces('datastore')),
    ]);

    expect(seen).toHaveLength(2);
    expect(new Set(seen).size).toBe(2);
    expect(seen.some((y) => y.includes(cmd(LIVE_HASH, 'redis')) && y.includes(cmd(RENDERED_HASH, 'hub-api')))).toBe(
      true,
    );
    expect(seen.some((y) => y.includes(cmd(LIVE_HASH, 'hub-api')) && y.includes(cmd(RENDERED_HASH, 'redis')))).toBe(
      true,
    );
  });

  it('refuses when process-compose reports no supervised processes', async () => {
    const { svc, pc } = scopedService();
    pc.listAll.mockResolvedValue([]);

    await expect(svc.applyOverlay(writeCfg(), applyScopeNamespaces('hub'))).rejects.toThrow(/no supervised processes/);
    expect(pc.projectUpdate).not.toHaveBeenCalled();
  });

  it('refuses a config that declares no processes map', async () => {
    const { svc, pc } = scopedService();
    const dir = mkdtempSync(join(tmpdir(), 'lab-noproc-'));
    const cfgPath = join(dir, 'process-compose.yaml');
    writeFileSync(cfgPath, 'version: "0.5"\n');

    await expect(svc.applyOverlay(cfgPath, applyScopeNamespaces('hub'))).rejects.toThrow(/declares no processes map/);
    expect(pc.projectUpdate).not.toHaveBeenCalled();
  });

  it('refuses when the submitted config no longer matches the running out-of-scope spec', async () => {
    const seen = new Map<string, number>();
    const { svc, pc } = scopedService({
      redis: () => {
        const n = (seen.get('redis') ?? 0) + 1;
        seen.set('redis', n);
        return Promise.resolve(n < 3 ? live.redis : { ...live.redis, command: cmd(LIVE_HASH, 'redis-moved') });
      },
    });

    await expect(svc.applyOverlay(writeCfg(), applyScopeNamespaces('hub'))).rejects.toThrow(
      /redis would be recreated outside the namespace\{hub\} scope \(command differ\)/,
    );
    expect(pc.projectUpdate).not.toHaveBeenCalled();
  });

  it('leaves every out-of-scope process spec identical to the one it is running', async () => {
    const { svc, pc } = scopedService();

    await svc.applyOverlay(writeCfg(), applyScopeNamespaces('hub'));

    const procs = submitted(pc);
    expect(procs.redis).toEqual(bringUpOf(live).redis);
    expect(procs.lab).toEqual(bringUpOf(live).lab);
  });

  it('still applies the rendered spec to the in-scope namespace', async () => {
    const { svc, pc } = scopedService();

    await svc.applyOverlay(writeCfg(), applyScopeNamespaces('hub'));

    const procs = submitted(pc);
    expect(procs['hub-api'].command).toBe(cmd(RENDERED_HASH, 'hub-api'));
    expect(procs['hub-api'].environment).toEqual(['HUB_PORT=3010']);
  });

  it('pins the control namespace even under the widest scope', async () => {
    const { svc, pc } = scopedService();

    await svc.applyOverlay(writeCfg(), APPLY_SCOPE_ALL);

    const procs = submitted(pc);
    expect(procs.lab.command).toBe(live.lab.command);
    expect(procs.lab.environment).toEqual(live.lab.environment);
    expect(procs.redis.command).toBe(cmd(RENDERED_HASH, 'redis'));
  });

  it('keeps an out-of-scope process disabled when the rendered config would enable it', async () => {
    const { svc, pc } = scopedService();
    pc.processInfo.mockImplementation((name: string) =>
      Promise.resolve(name === 'redis' ? { ...live.redis, disabled: true } : live[name]),
    );

    await svc.applyOverlay(writeCfg(), applyScopeNamespaces('hub'));

    expect(submitted(pc).redis.disabled).toBe(true);
  });

  it('fails the apply when a running spec cannot be read, rather than swapping the process', async () => {
    const { svc, pc } = scopedService({ redis: () => Promise.reject(new Error('HTTP 404')) });

    await expect(svc.applyOverlay(writeCfg(), applyScopeNamespaces('hub'))).rejects.toThrow(/redis/);
    expect(pc.projectUpdate).not.toHaveBeenCalled();
  });

  it('fails the apply when a running spec reports no command', async () => {
    const { svc, pc } = scopedService({ redis: () => Promise.resolve({ environment: [] }) });

    await expect(svc.applyOverlay(writeCfg(), applyScopeNamespaces('hub'))).rejects.toThrow(/redis/);
    expect(pc.projectUpdate).not.toHaveBeenCalled();
  });

  const applied = (state: string, specs: Record<string, unknown>): void => {
    mkdirSync(join(state, 'lab'), { recursive: true });
    writeFileSync(join(state, 'lab', 'overlay-process-compose.yaml'), dumpYaml({ processes: specs }));
  };

  const appliedRedis = (state: string, over: Record<string, unknown> = {}): void =>
    applied(state, {
      redis: {
        command: live.redis.command,
        environment: live.redis.environment,
        namespace: 'datastore',
        readiness_probe: { exec: { command: 'redis-cli ping' } },
        availability: { restart: 'always' },
        shutdown: { signal: 15 },
        ...over,
      },
    });

  it('writes the submitted config to one reused state-dir path, leaving no temp directory behind', async () => {
    const cfgA = writeCfg();
    const cfgB = writeCfg();
    const { svc, pc } = scopedService();
    scratchTmpDir();

    await svc.applyOverlay(cfgA, applyScopeNamespaces('hub'));
    await svc.applyOverlay(cfgB, applyScopeNamespaces('hub'));

    const expected = join(stateDir(), 'lab', 'overlay-process-compose.yaml');
    expect(submittedPath(pc, 0)).toBe(expected);
    expect(submittedPath(pc, 1)).toBe(expected);
    expect(readdirSync(tmpdir())).toEqual([]);
  });

  it('leaves no temp directory behind when the apply is refused', async () => {
    const cfg = writeCfg();
    const { svc, pc } = scopedService({ redis: () => Promise.reject(new Error('HTTP 404')) });
    scratchTmpDir();

    await expect(svc.applyOverlay(cfg, applyScopeNamespaces('hub'))).rejects.toThrow(/redis/);

    expect(pc.projectUpdate).not.toHaveBeenCalled();
    expect(readdirSync(tmpdir())).toEqual([]);
  });

  it('keeps a supervised out-of-scope process the new render no longer declares', async () => {
    appliedRedis(stateDir());
    const { svc, pc } = scopedService();

    await svc.applyOverlay(writeCfg(['redis']), applyScopeNamespaces('hub'));

    const procs = submitted(pc);
    expect(procs.redis.command).toBe(live.redis.command);
    expect(procs.redis.environment).toEqual(live.redis.environment);
    expect(procs.redis.namespace).toBe('datastore');
  });

  it('revives it with the readiness_probe, availability and shutdown the last apply gave it', async () => {
    appliedRedis(stateDir());
    const { svc, pc } = scopedService();

    await svc.applyOverlay(writeCfg(['redis']), applyScopeNamespaces('hub'));

    const procs = submitted(pc);
    expect(procs.redis.readiness_probe).toEqual({ exec: { command: 'redis-cli ping' } });
    expect(procs.redis.availability).toEqual({ restart: 'always' });
    expect(procs.redis.shutdown).toEqual({ signal: 15 });
  });

  it('refuses to revive a dropped process when no applied config can source its spec', async () => {
    const { svc, pc } = scopedService();

    await expect(svc.applyOverlay(writeCfg(['redis']), applyScopeNamespaces('hub'))).rejects.toThrow(/redis/);
    expect(pc.projectUpdate).not.toHaveBeenCalled();
  });

  it('refuses to revive from an applied config that no longer describes the running process', async () => {
    appliedRedis(stateDir(), { command: 'exec redis-server --port 9999' });
    const { svc, pc } = scopedService();

    await expect(svc.applyOverlay(writeCfg(['redis']), applyScopeNamespaces('hub'))).rejects.toThrow(/redis/);
    expect(pc.projectUpdate).not.toHaveBeenCalled();
  });

  it('refuses to revive from an applied config that is silent about the process', async () => {
    applied(stateDir(), { postgres: { command: 'exec postgres', environment: [] } });
    const { svc, pc } = scopedService();

    await expect(svc.applyOverlay(writeCfg(['redis']), applyScopeNamespaces('hub'))).rejects.toThrow(/redis/);
    expect(pc.projectUpdate).not.toHaveBeenCalled();
  });

  it('revives a dropped process under a project environment without counting that block twice', async () => {
    const projectEnv = ['STACK_SLOT=3'];
    mkdirSync(join(stateDir(), 'lab'), { recursive: true });
    writeFileSync(
      join(stateDir(), 'lab', 'overlay-process-compose.yaml'),
      dumpYaml({
        environment: projectEnv,
        processes: {
          redis: { command: live.redis.command, environment: live.redis.environment, namespace: 'datastore' },
        },
      }),
    );
    const { svc, pc } = scopedService({}, underProjectEnv(projectEnv));

    await svc.applyOverlay(writeCfg(['redis'], projectEnv), applyScopeNamespaces('hub'));

    expect(submitted(pc).redis.command).toBe(live.redis.command);
  });

  it('pins out-of-scope processes when the render drops an entry from the project environment', async () => {
    const { svc, pc } = scopedService({}, underProjectEnv(['STACK_SLOT=3', 'STACK_EXTRA=1']));

    await svc.applyOverlay(writeCfg([], ['STACK_SLOT=3']), applyScopeNamespaces('hub'));

    const procs = submitted(pc);
    expect(procs.lab.environment).toEqual(['STACK_SLOT=3', 'STACK_EXTRA=1', 'LAB_PORT=3002']);
    expect(procs.redis.environment).toEqual(['STACK_SLOT=3', 'STACK_EXTRA=1', 'REDIS_PORT=6379']);
  });

  it('lets a supervised in-scope process the new render no longer declares go', async () => {
    const { svc, pc } = scopedService();

    await svc.applyOverlay(writeCfg(['redis']), applyScopeNamespaces('datastore'));

    expect(pc.projectUpdate).toHaveBeenCalled();
    expect(submitted(pc).redis).toBeUndefined();
  });

  it('refuses a dropped out-of-scope process whose depends_on cannot be re-declared', async () => {
    const { svc, pc } = scopedService({
      redis: () => Promise.resolve({ ...live.redis, dependsOn: { postgres: { condition: 3 } } }),
    });

    await expect(svc.applyOverlay(writeCfg(['redis']), applyScopeNamespaces('hub'))).rejects.toThrow(/redis/);
    expect(pc.projectUpdate).not.toHaveBeenCalled();
  });

  it('refuses to submit a config that would delete a supervised out-of-scope process', async () => {
    const { svc, pc } = scopedService();
    vi.spyOn(
      svc as unknown as {
        pinOutOfScope(cfgPath: string): Promise<{
          path: string;
          namespaces: Map<string, string>;
          baselines: Map<string, Record<string, unknown>>;
        }>;
      },
      'pinOutOfScope',
    ).mockImplementation(async (cfgPath: string) => ({
      path: cfgPath,
      namespaces: new Map([
        ['hub-api', 'hub'],
        ['redis', 'datastore'],
        ['lab', 'control'],
      ]),
      baselines: new Map(),
    }));

    await expect(svc.applyOverlay(writeCfg(['redis']), applyScopeNamespaces('hub'))).rejects.toThrow(/redis/);
    expect(pc.projectUpdate).not.toHaveBeenCalled();
  });

  it('refuses to submit a config that would still recreate an out-of-scope process', async () => {
    const { svc, pc } = scopedService();
    vi.spyOn(
      svc as unknown as {
        pinOutOfScope(cfgPath: string): Promise<{
          path: string;
          namespaces: Map<string, string>;
          baselines: Map<string, Record<string, unknown>>;
        }>;
      },
      'pinOutOfScope',
    ).mockImplementation(async (cfgPath: string) => ({
      path: cfgPath,
      namespaces: new Map([
        ['hub-api', 'hub'],
        ['redis', 'datastore'],
        ['lab', 'control'],
      ]),
      baselines: new Map(),
    }));

    await expect(svc.applyOverlay(writeCfg(), applyScopeNamespaces('hub'))).rejects.toThrow(/redis/);
    expect(pc.projectUpdate).not.toHaveBeenCalled();
  });
  describe('pinning to the spec the daemon was given', () => {
    const probe = (port: number) => ({
      http_get: { host: '127.0.0.1', path: '/api/health', port, scheme: 'http' },
      initial_delay_seconds: 3,
      period_seconds: 2,
      timeout_seconds: 5,
      success_threshold: 1,
      failure_threshold: 60,
    });
    const availability = { restart: 'on_failure', max_restarts: 5 };
    const shutdown = { signal: 15, timeout_seconds: 10 };

    const running: Record<string, PcProcessConfig> = {
      'hub-api': {
        command: cmd(LIVE_HASH, 'hub-api'),
        environment: ['HUB_PORT=3000'],
        dependsOn: {},
        namespace: 'hub',
      },
      lab: {
        command: cmd(LIVE_HASH, 'lab'),
        environment: ['LAB_PORT=3002', 'LAB_WEB_PORT=3005'],
        namespace: 'control',
        description: 'Control Center API',
      },
      'lab-web': { command: cmd(LIVE_HASH, 'lab-web'), namespace: 'control', description: 'Control Center Web' },
      'spoke-watch': {
        command: cmd(LIVE_HASH, 'spoke-watch'),
        namespace: 'spoke',
        description: 'Bridge build watcher',
      },
      fleet: { command: cmd(LIVE_HASH, 'fleet'), environment: ['FLEET_PARALLEL=4'], namespace: 'fleet' },
    };

    const bringUp = (): Record<string, Record<string, unknown>> => ({
      'hub-api': {
        command: cmd(LIVE_HASH, 'hub-api'),
        environment: ['HUB_PORT=3000'],
        namespace: 'hub',
        depends_on: {},
      },
      lab: {
        command: cmd(LIVE_HASH, 'lab'),
        description: 'Control Center API',
        namespace: 'control',
        environment: ['LAB_PORT=3002', 'LAB_WEB_PORT=3005'],
        depends_on: {},
        disabled: false,
        availability,
        readiness_probe: probe(3002),
        shutdown,
      },
      'lab-web': {
        command: cmd(LIVE_HASH, 'lab-web'),
        description: 'Control Center Web',
        namespace: 'control',
        environment: [],
        depends_on: {},
        disabled: false,
        availability,
        readiness_probe: probe(3005),
        shutdown,
      },
      'spoke-watch': {
        command: cmd(LIVE_HASH, 'spoke-watch'),
        description: 'Bridge build watcher',
        namespace: 'spoke',
        environment: [],
        depends_on: {},
        availability,
        shutdown,
      },
      fleet: {
        command: cmd(LIVE_HASH, 'fleet'),
        namespace: 'fleet',
        environment: ['FLEET_PARALLEL=4'],
        availability: { restart: 'exit_on_failure' },
      },
    });

    const writeRender = (edit: (procs: Record<string, Record<string, unknown>>) => void = () => {}): string => {
      const procs = bringUp();
      for (const [name, spec] of Object.entries(procs)) {
        if (typeof spec.command === 'string') spec.command = spec.command.replace(LIVE_HASH, RENDERED_HASH);
        if (!['lab', 'lab-web', 'spoke-watch'].includes(name)) continue;
        delete spec.depends_on;
        delete spec.disabled;
        spec.shutdown = { signal: 15 };
      }
      procs['hub-api'].environment = ['HUB_PORT=3010'];
      edit(procs);
      const path = join(mkdtempSync(join(tmpdir(), 'lab-render-')), 'process-compose.yaml');
      writeFileSync(path, dumpYaml({ processes: procs }));
      return path;
    };

    const daemonService = (
      over: Partial<Record<string, () => Promise<PcProcessConfig>>> = {},
      started?: number | null,
    ) => scopedService(over, { running, bringUp: bringUp(), started });

    const OVERLAY_WRITTEN_S = 1_800_000_000;
    const appliedAt = (specs: Record<string, unknown>): void => {
      applied(stateDir(), specs);
      utimesSync(join(stateDir(), 'lab', 'overlay-process-compose.yaml'), OVERLAY_WRITTEN_S, OVERLAY_WRITTEN_S);
    };

    it('pins an out-of-scope process to the spec the daemon was given, not its normalized report', async () => {
      const { svc, pc } = daemonService();

      await svc.applyOverlay(writeRender(), applyScopeNamespaces('hub'));

      const procs = submitted(pc);
      expect(procs.lab).toEqual(bringUp().lab);
      expect(procs['lab-web']).toEqual(bringUp()['lab-web']);
      expect(procs['spoke-watch']).toEqual(bringUp()['spoke-watch']);
      expect(procs['hub-api'].environment).toEqual(['HUB_PORT=3010']);
    });

    it('refuses an apply whose submitted control spec differs from the running one in any compared field', async () => {
      const { svc, pc } = scopedService(
        {},
        {
          running: { ...running, lab: { ...running.lab, workingDir: '/new' } },
          bringUp: { ...bringUp(), lab: { ...bringUp().lab, working_dir: '/old' } },
        },
      );

      await expect(svc.applyOverlay(writeRender(), applyScopeNamespaces('hub'))).rejects.toThrow(
        /lab would be recreated outside .*working_dir/,
      );
      expect(pc.projectUpdate).not.toHaveBeenCalled();
    });

    it('a Redeploy keeps the fleet supervisor spec when only the task-file hash moved', async () => {
      const { svc, pc } = daemonService();

      await svc.applyOverlay(writeRender(), APPLY_SCOPE_ALL);

      const procs = submitted(pc);
      expect(procs.fleet.command).toBe(cmd(LIVE_HASH, 'fleet'));
      expect(procs['hub-api'].command).toBe(cmd(RENDERED_HASH, 'hub-api'));
    });

    it('a Redeploy recreates the fleet supervisor when its own spec moved beyond the task-file hash', async () => {
      const { svc, pc } = daemonService();

      await svc.applyOverlay(
        writeRender((procs) => {
          procs.fleet.environment = ['FLEET_PARALLEL=4', 'FLEET_X=1'];
        }),
        APPLY_SCOPE_ALL,
      );

      const procs = submitted(pc);
      expect(procs.fleet.environment).toEqual(['FLEET_PARALLEL=4', 'FLEET_X=1']);
      expect(procs.fleet.command).toBe(cmd(RENDERED_HASH, 'fleet'));
    });

    it('a spoke-scoped apply submits the fleet supervisor spec unchanged', async () => {
      const { svc, pc } = daemonService();

      await svc.applyOverlay(writeRender(), applyScopeNamespaces('spoke'));

      expect(submitted(pc).fleet).toEqual(bringUp().fleet);
    });

    it('pins from the bring-up config when the overlay file predates a recreate of the stack', async () => {
      applied(stateDir(), { lab: { ...bringUp().lab, command: cmd(STALE_HASH, 'lab') } });
      const { svc, pc } = daemonService();

      await svc.applyOverlay(writeRender(), applyScopeNamespaces('hub'));

      expect(submitted(pc).lab).toEqual(bringUp().lab);
    });

    it('a Redeploy keeps the fleet supervisor from the bring-up config when the overlay file predates a recreate', async () => {
      applied(stateDir(), { fleet: { ...bringUp().fleet, command: cmd(STALE_HASH, 'fleet') } });
      const { svc, pc } = daemonService();

      await svc.applyOverlay(writeRender(), APPLY_SCOPE_ALL);

      expect(submitted(pc).fleet).toEqual(bringUp().fleet);
    });

    it('still pins from the overlay file while it matches the running process exactly', async () => {
      const lab = { ...bringUp().lab, readiness_probe: probe(3102) };
      appliedAt({ lab });
      const { svc, pc } = daemonService({}, OVERLAY_WRITTEN_S * 1000 - 60_000);

      await svc.applyOverlay(writeRender(), applyScopeNamespaces('hub'));

      expect(submitted(pc).lab).toEqual(lab);
    });

    it('pins from the bring-up config when the overlay predates the daemon even though the command matches', async () => {
      appliedAt({
        lab: { ...bringUp().lab, readiness_probe: probe(3102), shutdown: { signal: 15, timeout_seconds: 15 } },
      });
      const { svc, pc } = daemonService({}, OVERLAY_WRITTEN_S * 1000 + 60_000);

      await svc.applyOverlay(writeRender(), applyScopeNamespaces('hub'));

      expect(submitted(pc).lab).toEqual(bringUp().lab);
    });

    it('refuses when the daemon start is unknown and the overlay and bring-up disagree on a rewritten field', async () => {
      appliedAt({ lab: { ...bringUp().lab, readiness_probe: probe(3102) } });
      const { svc, pc } = daemonService({}, null);

      await expect(svc.applyOverlay(writeRender(), applyScopeNamespaces('hub'))).rejects.toThrow(
        /cannot source the spec lab was started with/,
      );
      expect(pc.projectUpdate).not.toHaveBeenCalled();
    });

    it('refuses to pin a process the bring-up config no longer describes', async () => {
      const { svc, pc } = scopedService(
        {},
        { running, bringUp: { ...bringUp(), lab: { ...bringUp().lab, command: 'exec something-else' } } },
      );

      await expect(svc.applyOverlay(writeRender(), applyScopeNamespaces('hub'))).rejects.toThrow(
        /cannot source the spec lab was started with/,
      );
      expect(pc.projectUpdate).not.toHaveBeenCalled();
    });
  });
});

describe('featuresFromEnv', () => {
  it('derives no badge from LOCAL_SIMULATION_ENABLED', () => {
    const env = new Map([
      ['LOCAL_SIMULATION_ENABLED', 'true'],
      ['TFTP_ENABLED', 'true'],
    ]);

    expect(featuresFromEnv(env)).toEqual(['TFTP']);
  });
});
