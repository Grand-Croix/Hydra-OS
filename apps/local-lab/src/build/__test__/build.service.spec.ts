import { describe, expect, it, vi } from 'vitest';

import { stackEnv } from '../../ports';
import { RunnerService, type RunState } from '../../runner/runner.service';
import { OverlayStoreService } from '../../services/overlay-store';
import { RepoBranchService } from '../../services/repo-branch.service';
import { BuildService } from '../build.service';

function makeService(uplink: { iface: string; ip: string } | null, repoPath?: string) {
  const run: RunState = {
    runId: 'r1',
    section: 'build',
    opId: 'build-ipxe',
    label: 'iPXE',
    status: 'running',
    startedAt: 1,
    exitCode: null,
    log$: { next: vi.fn(), complete: vi.fn() } as never,
    lines: [],
    bytes: 0,
  };
  const runner = {
    create: vi.fn(() => run),
    emit: vi.fn(),
    finalize: vi.fn(),
    spawn: vi.fn((_run: RunState, _cmd: string, _args: string[], _env?: Record<string, string>) => Promise.resolve(0)),
  };
  const overlay = { bmUplink: vi.fn(() => uplink) };
  const repoBranch = { repoPath: vi.fn(() => repoPath) };
  const svc = new BuildService(
    runner as unknown as RunnerService,
    overlay as unknown as OverlayStoreService,
    repoBranch as unknown as RepoBranchService,
  );
  return { svc, runner, overlay, repoBranch };
}

describe('BuildService.buildIpxe — the chain URL follows the uplink', () => {
  it('passes --chain-base-url (uplink IP + spoke base port) when a bare-metal uplink is bound', () => {
    const { svc, runner } = makeService({ iface: 'eth0', ip: '10.0.0.5' });

    svc.buildIpxe();

    const args = runner.spawn.mock.calls[0][2];
    expect(args).toEqual(['-m', 'local.ipxe_build', '--force', '--chain-base-url', 'http://10.0.0.5:8000']);
  });

  it('passes only --force without an uplink', () => {
    const { svc, runner } = makeService(null);

    svc.buildIpxe();

    const args = runner.spawn.mock.calls[0][2];
    expect(args).toEqual(['-m', 'local.ipxe_build', '--force']);
    expect(args).not.toContain('--chain-base-url');
  });
});

describe('BuildService — local.* children build into this slot', () => {
  it('gives the iPXE build the slot endpoints and storage tree', () => {
    const { svc, runner } = makeService(null);

    svc.buildIpxe();

    expect(runner.spawn.mock.calls[0][3]).toMatchObject(stackEnv());
  });

  it('gives the netboot grub build the slot endpoints and storage tree', () => {
    const { svc, runner } = makeService(null);

    svc.buildNetbootGrub();

    expect(runner.spawn.mock.calls[0][3]).toMatchObject(stackEnv());
  });

  it('gives the live_initrd pack the slot endpoints and storage tree', async () => {
    const { svc, runner } = makeService(null, '/repo');

    svc.buildAgent();
    await vi.waitFor(() => expect(runner.finalize).toHaveBeenCalled());

    const initrd = runner.spawn.mock.calls.find((c) => c[2].includes('local.live_initrd'));
    expect(initrd?.[3]).toMatchObject(stackEnv());
    expect(initrd?.[3]).toHaveProperty('BRIDGE_ENDPOINT');
    expect(initrd?.[3]).toHaveProperty('BRIDGE_PERSISTENT_STORAGE');
  });
});
