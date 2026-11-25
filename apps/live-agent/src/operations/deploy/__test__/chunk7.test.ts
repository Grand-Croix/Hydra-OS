import { lstat, mkdir, mkdtemp, readdir, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../exec', () => ({
  run: vi.fn(),
}));

vi.mock('node:timers/promises', async () => {
  const actual = await vi.importActual<typeof import('node:timers/promises')>('node:timers/promises');
  return { ...actual, setTimeout: async () => {} };
});

import { clearOperationsForTests, getHandler } from '../../../dispatch/registry';
import { run } from '../../../exec';
import { type BufferedEntry, setLogSink } from '../../../logger';
import {
  HYDRA_ACS_DISABLE_SERVICE,
  HYDRA_ROCE_ECMP_SERVICE,
  HYDRA_ROCE_ECMP_SH,
  HYDRA_ROCE_QOS_SERVICE,
  HYDRA_ROCE_QOS_SH,
} from '../../../render/roce';
import { registerPowerCycleCleaner } from '.././cleanup';
import { registerEfiFinalizer } from '.././efi';
import { registerRoceChrootConfigurer } from '.././roce';

const runMock = vi.mocked(run);
const ctx = {} as never;
const OK = { exit_code: 0, stdout: '', stderr: '', duration_ms: 0 };

let tmpRoot: string;

beforeEach(async () => {
  tmpRoot = await mkdtemp(join(tmpdir(), 'deploy-chunk7-'));
  runMock.mockReset();
  runMock.mockResolvedValue(OK);
  clearOperationsForTests();
  registerEfiFinalizer();
  registerRoceChrootConfigurer();
  registerPowerCycleCleaner();
});

afterEach(async () => {
  await rm(tmpRoot, { recursive: true, force: true });
});

describe('deploy.finalizeEfi', () => {
  it('returns {skipped: true, cleaned: []} on non-UEFI systems', async () => {
    const handler = getHandler('deploy.finalizeEfi')!.handler;
    const result = await handler({ target_path: tmpRoot, uefi: false }, ctx);
    expect(result).toEqual({ skipped: true, cleaned: [] });
    expect(runMock).not.toHaveBeenCalled();
  });

  it('returns early with empty cleaned[] when /boot has no numbered EFI dirs', async () => {
    await mkdir(join(tmpRoot, 'boot/efi'), { recursive: true });
    const handler = getHandler('deploy.finalizeEfi')!.handler;
    const result = await handler({ target_path: tmpRoot, uefi: true }, ctx);
    expect(result).toEqual({ skipped: false, cleaned: [] });
    const updateGrub = runMock.mock.calls.find(([c, a]) => c === 'chroot' && (a ?? []).includes('update-grub'));
    expect(updateGrub).toBeDefined();
  });

  it('copies primary EFI into each numbered dir then unmounts + removes it', async () => {
    await mkdir(join(tmpRoot, 'boot/efi'), { recursive: true });
    await mkdir(join(tmpRoot, 'boot/efi2'), { recursive: true });
    await mkdir(join(tmpRoot, 'boot/efi3'), { recursive: true });

    const handler = getHandler('deploy.finalizeEfi')!.handler;
    const result = (await handler({ target_path: tmpRoot, uefi: true }, ctx)) as {
      cleaned: string[];
      skipped: boolean;
    };

    expect(result.skipped).toBe(false);
    expect(result.cleaned.sort()).toEqual([join(tmpRoot, 'boot/efi2'), join(tmpRoot, 'boot/efi3')].sort());

    const cpCalls = runMock.mock.calls.filter(
      ([c, a]) => c === 'chroot' && (a ?? []).some((arg) => arg.startsWith('cp -a /boot/efi/*')),
    );
    expect(cpCalls).toHaveLength(2);

    const umountCalls = runMock.mock.calls.filter(([c]) => c === 'umount');
    const umountPaths = umountCalls.map(([, a]) => (a ?? [])[0]).sort();
    expect(umountPaths).toEqual([join(tmpRoot, 'boot/efi2'), join(tmpRoot, 'boot/efi3')].sort());

    const remaining = await readdir(join(tmpRoot, 'boot'));
    expect(remaining).toEqual(['efi']);
  });

  it('skips a dir literally named "efi" (only numbered variants are cleaned)', async () => {
    await mkdir(join(tmpRoot, 'boot/efi'), { recursive: true });
    const handler = getHandler('deploy.finalizeEfi')!.handler;
    const result = (await handler({ target_path: tmpRoot, uefi: true }, ctx)) as { cleaned: string[] };
    expect(result.cleaned).toEqual([]);
  });

  it('throws when update-grub fails', async () => {
    await mkdir(join(tmpRoot, 'boot/efi'), { recursive: true });
    runMock.mockImplementation(async (cmd, args) => {
      if (cmd === 'chroot' && (args ?? []).includes('update-grub')) {
        return { ...OK, exit_code: 1, stderr: 'grub-mkconfig failed' };
      }
      return OK;
    });
    const handler = getHandler('deploy.finalizeEfi')!.handler;
    await expect(handler({ target_path: tmpRoot, uefi: true }, ctx)).rejects.toThrow(/update-grub failed/);
  });
});

describe('deploy.applyRoceChrootConfig', () => {
  const ACS_UNIT = 'etc/systemd/system/hydra-acs-disable.service';
  const ACS_LINK = 'etc/systemd/system/multi-user.target.wants/hydra-acs-disable.service';
  const ECMP_UNIT = 'etc/systemd/system/hydra-roce-ecmp.service';
  const ECMP_LINK = 'etc/systemd/system/multi-user.target.wants/hydra-roce-ecmp.service';
  const ECMP_SCRIPT = 'usr/local/sbin/hydra-roce-ecmp.sh';
  const QOS_UNIT = 'etc/systemd/system/hydra-roce-qos.service';
  const QOS_LINK = 'etc/systemd/system/multi-user.target.wants/hydra-roce-qos.service';
  const QOS_SCRIPT = 'usr/local/sbin/hydra-roce-qos.sh';

  // Without the ECMP unit enabled, a fresh provision has no routes between nodes' RoCE rails and multi-node
  // NCCL fails outright; the fragment's runcmd that used to enable it never runs on the provisioning boot.
  async function expectEcmpInstalledAndEnabled(): Promise<void> {
    const unit = await lstat(join(tmpRoot, ECMP_UNIT));
    expect(unit.isFile()).toBe(true);
    expect(unit.mode & 0o777).toBe(0o644);
    expect(await readFile(join(tmpRoot, ECMP_UNIT), 'utf8')).toBe(HYDRA_ROCE_ECMP_SERVICE);
    const script = await lstat(join(tmpRoot, ECMP_SCRIPT));
    expect(script.isFile()).toBe(true);
    expect(script.mode & 0o777).toBe(0o755);
    expect(await readFile(join(tmpRoot, ECMP_SCRIPT), 'utf8')).toBe(HYDRA_ROCE_ECMP_SH);
    expect(HYDRA_ROCE_ECMP_SERVICE).toContain(`ExecStart=/${ECMP_SCRIPT}`);
    const link = await lstat(join(tmpRoot, ECMP_LINK));
    expect(link.isSymbolicLink()).toBe(true);
    expect(await readlink(join(tmpRoot, ECMP_LINK))).toBe('/etc/systemd/system/hydra-roce-ecmp.service');
    // networkd must keep routes it did not create, or the first-boot netplan reapply wipes the ECMP routes
    const keep = join(tmpRoot, 'etc/systemd/networkd.conf.d/10-hydra-roce-ecmp.conf');
    expect((await lstat(keep)).mode & 0o777).toBe(0o644);
    expect(await readFile(keep, 'utf8')).toBe('[Network]\nManageForeignRoutes=no\n');
  }

  async function expectQosInstalledAndEnabled(): Promise<void> {
    const unit = await lstat(join(tmpRoot, QOS_UNIT));
    expect(unit.isFile()).toBe(true);
    expect(unit.mode & 0o777).toBe(0o644);
    expect(await readFile(join(tmpRoot, QOS_UNIT), 'utf8')).toBe(HYDRA_ROCE_QOS_SERVICE);
    const script = await lstat(join(tmpRoot, QOS_SCRIPT));
    expect(script.isFile()).toBe(true);
    expect(script.mode & 0o777).toBe(0o755);
    expect(await readFile(join(tmpRoot, QOS_SCRIPT), 'utf8')).toBe(HYDRA_ROCE_QOS_SH);
    expect(HYDRA_ROCE_QOS_SERVICE).toContain(`ExecStart=/${QOS_SCRIPT}`);
    const link = await lstat(join(tmpRoot, QOS_LINK));
    expect(link.isSymbolicLink()).toBe(true);
    expect(await readlink(join(tmpRoot, QOS_LINK))).toBe('/etc/systemd/system/hydra-roce-qos.service');
  }

  async function writePersistencedUnit(content = ''): Promise<void> {
    const unitDir = join(tmpRoot, 'usr/lib/systemd/system');
    await mkdir(unitDir, { recursive: true });
    await writeFile(join(unitDir, 'nvidia-persistenced.service'), content);
  }

  async function expectAcsInstalledAndEnabled(): Promise<void> {
    const unit = await lstat(join(tmpRoot, ACS_UNIT));
    expect(unit.isFile()).toBe(true);
    expect(unit.mode & 0o777).toBe(0o644);
    expect(await readFile(join(tmpRoot, ACS_UNIT), 'utf8')).toBe(HYDRA_ACS_DISABLE_SERVICE);
    const link = await lstat(join(tmpRoot, ACS_LINK));
    expect(link.isSymbolicLink()).toBe(true);
    expect(await readlink(join(tmpRoot, ACS_LINK))).toBe('/etc/systemd/system/hydra-acs-disable.service');
  }

  function sedCalls() {
    return runMock.mock.calls.filter(([c, a]) => c === 'chroot' && (a ?? []).includes('sed'));
  }

  let logs: BufferedEntry[];
  beforeEach(() => {
    logs = [];
    setLogSink((entry) => logs.push(entry));
  });
  afterEach(() => {
    setLogSink(null);
  });

  it('returns success=true when the service unit does not exist (best-effort)', async () => {
    const handler = getHandler('deploy.applyRoceChrootConfig')!.handler;
    const result = await handler({ target_path: tmpRoot }, ctx);
    expect(result).toEqual({ success: true });
    expect(sedCalls()).toHaveLength(0);
  });

  it('installs and enables the ACS-disable unit even when no persistenced unit exists', async () => {
    const handler = getHandler('deploy.applyRoceChrootConfig')!.handler;
    const result = await handler({ target_path: tmpRoot }, ctx);
    expect(result).toEqual({ success: true });
    await expectAcsInstalledAndEnabled();
  });

  it('installs and enables the ACS-disable unit alongside the persistenced edit', async () => {
    await writePersistencedUnit();
    const handler = getHandler('deploy.applyRoceChrootConfig')!.handler;
    const result = await handler({ target_path: tmpRoot }, ctx);
    expect(result).toEqual({ success: true });
    await expectAcsInstalledAndEnabled();
    expect(sedCalls()).toHaveLength(1);
  });

  it('installs and enables the ECMP route unit and its script', async () => {
    const handler = getHandler('deploy.applyRoceChrootConfig')!.handler;
    const result = await handler({ target_path: tmpRoot }, ctx);
    expect(result).toEqual({ success: true });
    await expectEcmpInstalledAndEnabled();
  });

  it('installs and enables the RoCE QoS unit and its script, since the fragment runcmd never enables it', async () => {
    const handler = getHandler('deploy.applyRoceChrootConfig')!.handler;
    const result = await handler({ target_path: tmpRoot }, ctx);
    expect(result).toEqual({ success: true });
    await expectQosInstalledAndEnabled();
  });

  it('still installs the ACS and ECMP units when the QoS step fails, and warns that RoCE runs lossy', async () => {
    await mkdir(join(tmpRoot, 'usr/local/sbin'), { recursive: true });
    await mkdir(join(tmpRoot, QOS_SCRIPT, 'blocker'), { recursive: true });

    const handler = getHandler('deploy.applyRoceChrootConfig')!.handler;
    const result = await handler({ target_path: tmpRoot }, ctx);
    expect(result).toEqual({ success: false });
    await expectAcsInstalledAndEnabled();
    await expectEcmpInstalledAndEnabled();
    const warning = logs.find((e) => e.log_level === 'warn' && e.message.includes('hydra-roce-qos.service'));
    expect(warning?.message).toContain('RoCE runs lossy');
  });

  it('replaces a pre-existing symlink at the ECMP script path instead of writing through it', async () => {
    const decoy = join(tmpRoot, 'decoy.sh');
    await writeFile(decoy, 'original');
    await mkdir(join(tmpRoot, 'usr/local/sbin'), { recursive: true });
    await symlink(decoy, join(tmpRoot, ECMP_SCRIPT));

    const handler = getHandler('deploy.applyRoceChrootConfig')!.handler;
    const result = await handler({ target_path: tmpRoot }, ctx);
    expect(result).toEqual({ success: true });
    await expectEcmpInstalledAndEnabled();
    expect(await readFile(decoy, 'utf8')).toBe('original');
  });

  it('still installs the ACS unit when the ECMP step fails, and warns about cross-node RDMA', async () => {
    await mkdir(join(tmpRoot, 'usr/local'), { recursive: true });
    await writeFile(join(tmpRoot, 'usr/local/sbin'), '');

    const handler = getHandler('deploy.applyRoceChrootConfig')!.handler;
    const result = await handler({ target_path: tmpRoot }, ctx);
    expect(result).toEqual({ success: false });
    await expectAcsInstalledAndEnabled();
    const warning = logs.find((e) => e.log_level === 'warn' && e.message.includes('hydra-roce-ecmp.service'));
    expect(warning?.message).toContain('cross-node RDMA');
  });

  it('replaces a pre-existing symlink at the unit path instead of writing through it', async () => {
    const decoy = join(tmpRoot, 'decoy.service');
    await writeFile(decoy, 'original');
    await mkdir(join(tmpRoot, 'etc/systemd/system'), { recursive: true });
    await symlink(decoy, join(tmpRoot, ACS_UNIT));

    const handler = getHandler('deploy.applyRoceChrootConfig')!.handler;
    const result = await handler({ target_path: tmpRoot }, ctx);
    expect(result).toEqual({ success: true });
    await expectAcsInstalledAndEnabled();
    expect(await readFile(decoy, 'utf8')).toBe('original');
  });

  it('replaces a pre-existing symlink at the wants path with the correct link', async () => {
    const decoy = join(tmpRoot, 'decoy.service');
    await writeFile(decoy, 'original');
    await mkdir(join(tmpRoot, 'etc/systemd/system/multi-user.target.wants'), { recursive: true });
    await symlink(decoy, join(tmpRoot, ACS_LINK));

    const handler = getHandler('deploy.applyRoceChrootConfig')!.handler;
    const result = await handler({ target_path: tmpRoot }, ctx);
    expect(result).toEqual({ success: true });
    await expectAcsInstalledAndEnabled();
    expect(await readFile(decoy, 'utf8')).toBe('original');
  });

  it('is idempotent across re-runs (one unit file, one wants link)', async () => {
    const handler = getHandler('deploy.applyRoceChrootConfig')!.handler;
    expect(await handler({ target_path: tmpRoot }, ctx)).toEqual({ success: true });
    expect(await handler({ target_path: tmpRoot }, ctx)).toEqual({ success: true });
    await expectAcsInstalledAndEnabled();
    await expectEcmpInstalledAndEnabled();
    await expectQosInstalledAndEnabled();
    expect((await readdir(join(tmpRoot, 'etc/systemd/system'))).sort()).toEqual([
      'hydra-acs-disable.service',
      'hydra-roce-ecmp.service',
      'hydra-roce-qos.service',
      'multi-user.target.wants',
    ]);
    expect((await readdir(join(tmpRoot, 'etc/systemd/system/multi-user.target.wants'))).sort()).toEqual([
      'hydra-acs-disable.service',
      'hydra-roce-ecmp.service',
      'hydra-roce-qos.service',
    ]);
  });

  it('returns success=false with a warning (not throw) when the ACS step fails, and still runs sed', async () => {
    await writePersistencedUnit();
    await mkdir(join(tmpRoot, 'etc/systemd'), { recursive: true });
    await writeFile(join(tmpRoot, 'etc/systemd/system'), '');

    const handler = getHandler('deploy.applyRoceChrootConfig')!.handler;
    const result = await handler({ target_path: tmpRoot }, ctx);
    expect(result).toEqual({ success: false });
    expect(sedCalls()).toHaveLength(1);
    const warning = logs.find((e) => e.log_level === 'warn' && e.message.includes('hydra-acs-disable.service'));
    expect(warning?.message).toContain('GPUDirect RDMA');
  });

  it('runs sed in chroot when the service unit exists', async () => {
    await writePersistencedUnit('ExecStart=/usr/bin/nvidia-persistenced --no-persistence-mode\n');

    const handler = getHandler('deploy.applyRoceChrootConfig')!.handler;
    const result = await handler({ target_path: tmpRoot }, ctx);
    expect(result).toEqual({ success: true });

    const sedCall = sedCalls()[0];
    expect(sedCall).toBeDefined();
    expect(sedCall![1]).toEqual([
      tmpRoot,
      'sed',
      '-i',
      's/\\s*--no-persistence-mode//g',
      '/usr/lib/systemd/system/nvidia-persistenced.service',
    ]);
  });

  it('returns success=false (not throw) when sed exits non-zero, with the ACS unit still installed', async () => {
    await writePersistencedUnit();
    runMock.mockImplementation(async (cmd, args) =>
      cmd === 'chroot' && (args ?? []).includes('sed') ? { ...OK, exit_code: 1, stderr: 'sed: permission denied' } : OK,
    );

    const handler = getHandler('deploy.applyRoceChrootConfig')!.handler;
    const result = await handler({ target_path: tmpRoot }, ctx);
    expect(result).toEqual({ success: false });
    expect(sedCalls()).toHaveLength(1);
    await expectAcsInstalledAndEnabled();
  });
});

describe('deploy.powerCycleCleanup', () => {
  it('removes *-is-merged files at the top of target_path', async () => {
    await writeFile(join(tmpRoot, 'usr-is-merged'), '');
    await writeFile(join(tmpRoot, 'var-is-merged'), '');
    await writeFile(join(tmpRoot, 'not-a-merge-marker'), 'keep');

    const handler = getHandler('deploy.powerCycleCleanup')!.handler;
    await handler({ target_path: tmpRoot }, ctx);

    const remaining = await readdir(tmpRoot);
    expect(remaining.sort()).toEqual(['not-a-merge-marker']);
  });

  it('removes numbered /boot/efiN directories but keeps /boot/efi', async () => {
    await mkdir(join(tmpRoot, 'boot/efi'), { recursive: true });
    await mkdir(join(tmpRoot, 'boot/efi2'), { recursive: true });
    await mkdir(join(tmpRoot, 'boot/efi3'), { recursive: true });
    await mkdir(join(tmpRoot, 'boot/not-efi-dir'), { recursive: true });

    const handler = getHandler('deploy.powerCycleCleanup')!.handler;
    await handler({ target_path: tmpRoot }, ctx);

    const remaining = await readdir(join(tmpRoot, 'boot'));
    expect(remaining.sort()).toEqual(['efi', 'not-efi-dir']);
  });

  it('runs xfs_freeze -f then -u', async () => {
    const handler = getHandler('deploy.powerCycleCleanup')!.handler;
    await handler({ target_path: tmpRoot }, ctx);

    const freezeCalls = runMock.mock.calls.filter(([c]) => c === 'xfs_freeze');
    expect(freezeCalls).toHaveLength(2);
    expect(freezeCalls[0]![1]).toEqual(['-f', tmpRoot]);
    expect(freezeCalls[1]![1]).toEqual(['-u', tmpRoot]);
  });

  it('runs chroot sync', async () => {
    const handler = getHandler('deploy.powerCycleCleanup')!.handler;
    await handler({ target_path: tmpRoot }, ctx);

    const chrootSyncCall = runMock.mock.calls.find(([c, a]) => c === 'chroot' && (a ?? []).includes('sync'));
    expect(chrootSyncCall).toBeDefined();
  });

  it('never throws even when every command fails', async () => {
    runMock.mockResolvedValue({ ...OK, exit_code: 1, stderr: 'everything broken' });

    const handler = getHandler('deploy.powerCycleCleanup')!.handler;
    const result = await handler({ target_path: tmpRoot }, ctx);
    expect(result).toEqual({ success: true });
  });
}, 15_000);
