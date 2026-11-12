import { beforeEach, describe, expect, it, vi } from 'vitest';

import { applyScopeNamespaces } from '../apply-scope';
import type { ProcessComposeClient } from '../process-compose.client';
import {
  extractFleetPaths,
  FORCED_RENDER_TIMEOUT_MS,
  RENDER_TIMEOUT_MS,
  RenderedConfigService,
} from '../rendered-config.service';
import { useScratchState } from './isolated-state';

const { fsMock, execMock } = vi.hoisted(
  (): {
    fsMock: {
      copies: { src: string; dst: string }[];
      renames: { tmp: string; dst: string }[];
      unlinked: string[];
      ops: string[];
      copyError: Error | null;
    };
    execMock: { timeouts: (number | undefined)[]; error: Error | null; stdout: string };
  } => ({
    fsMock: { copies: [], renames: [], unlinked: [], ops: [], copyError: null },
    execMock: { timeouts: [], error: null, stdout: '' },
  }),
);

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return {
    ...actual,
    execFile: (
      _file: string,
      _args: string[],
      opts: { timeout?: number },
      cb: (err: Error | null, out: { stdout: string; stderr: string }) => void,
    ) => {
      execMock.timeouts.push(opts.timeout);
      cb(execMock.error, { stdout: execMock.stdout, stderr: '' });
    },
  };
});

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  const { tmpdir } = await import('node:os');
  return {
    ...actual,
    mkdirSync: vi.fn((p: string, opts?: { recursive?: boolean }) => {
      if (p.startsWith(tmpdir())) actual.mkdirSync(p, opts);
    }),
    rmSync: vi.fn((p: string, opts?: { force?: boolean }) => {
      if (p.startsWith(tmpdir())) return actual.rmSync(p, opts);
      if (!opts?.force) throw Object.assign(new Error(`ENOENT: ${p}`), { code: 'ENOENT' });
      fsMock.ops.push(`rm:${p}`);
    }),
    unlinkSync: vi.fn((p: string) => {
      fsMock.unlinked.push(p);
      fsMock.ops.push(`unlink:${p}`);
    }),
    copyFileSync: vi.fn((src: string, dst: string) => {
      const copyError = fsMock.copyError;
      if (copyError) {
        fsMock.copyError = null;
        throw copyError;
      }
      fsMock.copies.push({ src, dst });
      fsMock.ops.push(`copy:${dst}`);
    }),
    renameSync: vi.fn((tmp: string, dst: string) => {
      if (dst.startsWith(tmpdir())) return actual.renameSync(tmp, dst);
      fsMock.renames.push({ tmp, dst });
      fsMock.ops.push(`rename:${dst}`);
    }),
  };
});

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CFG_TEXT = [
  'environment:',
  '  - LOCAL_FLEET_SOURCE = "/nix/store/abc-fleet/fleet.yml"',
  '  - LOCAL_FLEET_PATH = "/state/local/fleet.yaml"',
  'processes: {}',
  '',
].join('\n');

const writeCfg = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'lab-staging-'));
  const cfgPath = join(dir, 'process-compose.yaml');
  writeFileSync(cfgPath, CFG_TEXT);
  return cfgPath;
};

const writeYaml = (text: string): string => {
  const dir = mkdtempSync(join(tmpdir(), 'lab-extract-'));
  const cfgPath = join(dir, 'process-compose.yaml');
  writeFileSync(cfgPath, text);
  return cfgPath;
};

function makeService() {
  const pc = {
    listAll: vi.fn(async () => []),
    projectUpdate: vi.fn(async () => ({ updated: [], added: [], removed: [] })),
  };
  return new RenderedConfigService(pc as unknown as ProcessComposeClient);
}

describe('RenderedConfigService fleet.yml staging — D1.1 desired vs staged split', () => {
  useScratchState();

  beforeEach(() => {
    fsMock.copies = [];
    fsMock.renames = [];
    fsMock.unlinked = [];
    fsMock.ops = [];
    fsMock.copyError = null;
    execMock.timeouts = [];
    execMock.error = null;
    execMock.stdout = '';
  });

  it('renderDesiredFleetYaml copies to <sibling>.tmp then renames onto fleet.desired.yaml (never the staged fleet.yaml)', async () => {
    const svc = makeService();
    vi.spyOn(svc, 'renderedConfigPath').mockResolvedValue(writeCfg());

    const out = await svc.renderDesiredFleetYaml();

    expect(out).toBe('/state/local/fleet.desired.yaml');
    expect(fsMock.copies).toEqual([
      { src: '/nix/store/abc-fleet/fleet.yml', dst: '/state/local/fleet.desired.yaml.tmp' },
    ]);
    expect(fsMock.renames).toEqual([
      { tmp: '/state/local/fleet.desired.yaml.tmp', dst: '/state/local/fleet.desired.yaml' },
    ]);
    expect(fsMock.ops).toEqual([
      'rm:/state/local/fleet.desired.yaml.tmp',
      'copy:/state/local/fleet.desired.yaml.tmp',
      'rename:/state/local/fleet.desired.yaml',
    ]);
  });

  it('refreshFleetYaml (cfgPath override) copies to <dst>.tmp then renames onto the staged fleet.yaml', async () => {
    const svc = makeService();

    const out = await svc.refreshFleetYaml(writeCfg());

    expect(out).toBe('/state/local/fleet.yaml');
    expect(fsMock.copies).toEqual([{ src: '/nix/store/abc-fleet/fleet.yml', dst: '/state/local/fleet.yaml.tmp' }]);
    expect(fsMock.renames).toEqual([{ tmp: '/state/local/fleet.yaml.tmp', dst: '/state/local/fleet.yaml' }]);
    expect(fsMock.unlinked).toEqual([]);
    expect(fsMock.ops).toEqual([
      'rm:/state/local/fleet.yaml.tmp',
      'copy:/state/local/fleet.yaml.tmp',
      'rename:/state/local/fleet.yaml',
    ]);
  });

  it('refreshFleetYaml with no cfgPath forces a fresh eval (buildRenderedConfig refreshEvalCache)', async () => {
    const svc = makeService();
    const build = vi.spyOn(svc, 'buildRenderedConfig').mockResolvedValue(writeCfg());

    const out = await svc.refreshFleetYaml();

    expect(build).toHaveBeenCalledWith({ refreshEvalCache: true, timeoutMs: FORCED_RENDER_TIMEOUT_MS });
    expect(out).toBe('/state/local/fleet.yaml');
  });

  it('refreshFleetYaml returns null (no copy) when the forced eval fails', async () => {
    const svc = makeService();
    vi.spyOn(svc, 'buildRenderedConfig').mockRejectedValue(new Error('nix eval failed'));

    expect(await svc.refreshFleetYaml()).toBeNull();
    expect(fsMock.copies).toEqual([]);
  });

  it('the zone-roster restage reports the build error instead of null', async () => {
    const svc = makeService();
    vi.spyOn(svc, 'buildRenderedConfig').mockRejectedValue(new Error('devenv build failed: eval error'));

    const out = await svc.refreshFleetYamlResult();

    expect('error' in out && out.error).toContain('eval error');
    expect(fsMock.copies).toEqual([]);
  });

  it('the forced restage builds with the long timeout while the status render keeps 300 s', async () => {
    const svc = makeService();
    execMock.stdout = JSON.stringify({ 'process.managers.process-compose.configFile': writeCfg() });

    const out = await svc.refreshFleetYamlResult();
    svc.invalidateRenderedConfig();
    await svc.renderedConfigPath();

    expect(out).toEqual({ path: '/state/local/fleet.yaml' });
    expect(execMock.timeouts).toEqual([FORCED_RENDER_TIMEOUT_MS, RENDER_TIMEOUT_MS]);
    expect([FORCED_RENDER_TIMEOUT_MS, RENDER_TIMEOUT_MS]).toEqual([900_000, 300_000]);
  });

  it('names a timed-out build in the restage error', async () => {
    const svc = makeService();
    execMock.error = Object.assign(new Error('Command failed: devenv build'), { killed: true, signal: 'SIGTERM' });

    const out = await svc.refreshFleetYamlResult();

    expect('error' in out && out.error).toContain('timed out after 900 s');
    expect(fsMock.copies).toEqual([]);
  });

  it('names a missing fleet path in the restage error', async () => {
    const svc = makeService();
    const cfgPath = writeYaml(['environment:', '  - LOCAL_FLEET_PATH=/state/local/fleet.yaml', ''].join('\n'));

    const out = await svc.refreshFleetYamlResult(cfgPath);

    expect('error' in out && out.error).toContain('LOCAL_FLEET_SOURCE');
    expect(fsMock.copies).toEqual([]);
  });

  it('names the copy failure in the restage error', async () => {
    const svc = makeService();
    fsMock.copyError = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });

    const out = await svc.refreshFleetYamlResult(writeCfg());

    expect('error' in out && out.error).toContain('EACCES');
    expect(fsMock.renames).toEqual([]);
  });

  it('applyOverlay stages the fleet.yaml atomically via tmp+rename', async () => {
    const svc = makeService();

    const out = await svc.applyOverlay(writeCfg());

    expect(out).toBe('/state/local/fleet.yaml');
    expect(fsMock.copies).toEqual([{ src: '/nix/store/abc-fleet/fleet.yml', dst: '/state/local/fleet.yaml.tmp' }]);
    expect(fsMock.unlinked).toEqual([]);
    expect(fsMock.ops).toEqual([
      'rm:/state/local/fleet.yaml.tmp',
      'copy:/state/local/fleet.yaml.tmp',
      'rename:/state/local/fleet.yaml',
    ]);
  });

  it('applyOverlay stages the rendered fleet source, not the one the pin froze', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lab-scoped-fleet-'));
    const cfgPath = join(dir, 'process-compose.yaml');
    writeFileSync(
      cfgPath,
      [
        'processes:',
        '  hub-api:',
        '    namespace: hub',
        '    command: run-hub',
        '  fleet:',
        '    namespace: fleet',
        '    command: run-fleet',
        '    environment:',
        '      - LOCAL_FLEET_SOURCE=/nix/store/rendered-fleet/fleet.yml',
        '      - LOCAL_FLEET_PATH=/state/local/fleet.yaml',
        '',
      ].join('\n'),
    );
    const bringUpPath = join(dir, 'bring-up.yaml');
    writeFileSync(
      bringUpPath,
      [
        'processes:',
        '  hub-api:',
        '    namespace: hub',
        '    command: run-hub',
        '  fleet:',
        '    namespace: fleet',
        '    command: run-fleet',
        '    environment:',
        '      - LOCAL_FLEET_SOURCE=/nix/store/running-fleet/fleet.yml',
        '      - LOCAL_FLEET_PATH=/state/local/fleet.yaml',
        '',
      ].join('\n'),
    );
    const submittedPaths: string[] = [];
    const pc = {
      listAll: vi.fn(async () => [{ name: 'hub-api' }, { name: 'fleet' }]),
      projectConfigFiles: vi.fn(async () => [bringUpPath]),
      socketMtimeMs: vi.fn((): number | null => null),
      processInfo: vi.fn(async (name: string) =>
        name === 'fleet'
          ? {
              command: 'run-fleet',
              environment: [
                'LOCAL_FLEET_SOURCE=/nix/store/running-fleet/fleet.yml',
                'LOCAL_FLEET_PATH=/state/local/fleet.yaml',
              ],
              dependsOn: {},
              namespace: 'fleet',
            }
          : { command: 'run-hub', environment: [], dependsOn: {}, namespace: 'hub' },
      ),
      projectUpdate: vi.fn(async (submitted: string) => {
        submittedPaths.push(submitted);
        return { updated: [], added: [], removed: [] };
      }),
    };
    const svc = new RenderedConfigService(pc as unknown as ProcessComposeClient);

    const out = await svc.applyOverlay(cfgPath, applyScopeNamespaces('hub'));

    expect(out).toBe('/state/local/fleet.yaml');
    expect(submittedPaths[0]).not.toBe(cfgPath);
    expect(fsMock.copies).toEqual([{ src: '/nix/store/rendered-fleet/fleet.yml', dst: '/state/local/fleet.yaml.tmp' }]);
  });
});

describe('extractFleetPaths', () => {
  it('parses project-level spaced + quoted env entries', () => {
    expect(extractFleetPaths(writeCfg())).toEqual({
      source: '/nix/store/abc-fleet/fleet.yml',
      path: '/state/local/fleet.yaml',
    });
  });

  it('parses per-process bare KEY=value env entries', () => {
    const text = [
      'processes:',
      '  fleet:',
      '    environment:',
      '      - LOCAL_FLEET_SOURCE=/nix/store/xyz-fleet/fleet.yml',
      '      - LOCAL_FLEET_PATH=/state/local/fleet.yaml',
      '',
    ].join('\n');
    expect(extractFleetPaths(writeYaml(text))).toEqual({
      source: '/nix/store/xyz-fleet/fleet.yml',
      path: '/state/local/fleet.yaml',
    });
  });

  it('returns null when the markers are absent', () => {
    expect(extractFleetPaths(writeYaml('processes: {}\n'))).toBeNull();
  });

  it('returns null when the source is not a /nix/store path', () => {
    const text = [
      'environment:',
      '  - LOCAL_FLEET_SOURCE=/tmp/fleet.yml',
      '  - LOCAL_FLEET_PATH=/state/local/fleet.yaml',
      '',
    ].join('\n');
    expect(extractFleetPaths(writeYaml(text))).toBeNull();
  });
});
