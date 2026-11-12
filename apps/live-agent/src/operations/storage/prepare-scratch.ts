import type { OperationInput, OperationOutput } from '@repo/bridge-agent-protocol';
import { mkdir, readdir } from 'node:fs/promises';
import { z } from 'zod';

import { registerOperation } from '../../dispatch/registry';
import { getErrorMessage } from '../../errors';
import { run } from '../../exec';
import { makeLogger } from '../../logger';

const logger = makeLogger('storage.prepareScratch');

const PREPARE_TASK = 'storage.prepareScratch';
const RELEASE_TASK = 'storage.releaseScratch';

type PrepareScratchInput = OperationInput<'storage.prepareScratch'>;
type PrepareScratchOutput = OperationOutput<'storage.prepareScratch'>;
type ScratchDiskId = PrepareScratchInput['allowlist'][number];

// XFS labels hold at most 12 bytes; mkfs.xfs refuses a longer one.
export const SCRATCH_LABEL = 'brokkr-scr';
export const SCRATCH_MOUNT = '/scratch';
export const MIN_SCRATCH_BYTES = 500_000_000_000;

export interface DiskSignature {
  type: string;
  label: string | null;
}

export interface LsblkScratchDisk {
  name: string;
  serial: string | null;
  wwn: string | null;
  size: number;
  type: string;
  removable: boolean;
  hasChildren: boolean;
  mountpoints: string[];
}

export interface ScratchCandidate extends LsblkScratchDisk {
  holders: string[];
  signatures: DiskSignature[];
  blkidFoundSignature: boolean;
}

export type ScratchVerdict = 'blank' | 'ours' | 'rejected';

export interface ScratchChoice {
  disk: ScratchCandidate;
  verdict: 'blank' | 'ours';
}

export const NVME_NAMESPACE = /^nvme\d+n\d+$/;

function matchesEntry(entry: ScratchDiskId, disk: LsblkScratchDisk): boolean {
  if (entry.serial === null && entry.wwn === null) return false;
  return (entry.serial === null || entry.serial === disk.serial) && (entry.wwn === null || entry.wwn === disk.wwn);
}

export function onAllowlist(disk: LsblkScratchDisk, allowlist: ScratchDiskId[]): boolean {
  return allowlist.some((entry) => matchesEntry(entry, disk));
}

// Pass every block device lsblk lists: the hub cannot see disks its wipe skipped or never reported.
export function unambiguousEntries(allowlist: ScratchDiskId[], disks: LsblkScratchDisk[]): ScratchDiskId[] {
  return allowlist.filter((entry) => disks.filter((disk) => matchesEntry(entry, disk)).length === 1);
}

export function classifyScratchCandidate(disk: ScratchCandidate, allowlist: ScratchDiskId[]): ScratchVerdict {
  if (!onAllowlist(disk, allowlist)) return 'rejected';
  if (disk.type !== 'disk' || !NVME_NAMESPACE.test(disk.name) || disk.removable) return 'rejected';
  if (disk.hasChildren || disk.mountpoints.length > 0 || disk.holders.length > 0) return 'rejected';
  if (disk.size < MIN_SCRATCH_BYTES) return 'rejected';
  if (disk.signatures.length === 0 && !disk.blkidFoundSignature) return 'blank';
  const only = disk.signatures.length === 1 ? disk.signatures[0] : undefined;
  if (only?.type === 'xfs' && only.label === SCRATCH_LABEL) return 'ours';
  return 'rejected';
}

// Code-unit order: localeCompare would tie the choice to the live OS locale.
function compareText(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function compareNullable(a: string | null, b: string | null): number {
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  return compareText(a, b);
}

function byPreference(a: ScratchChoice, b: ScratchChoice): number {
  return (
    Number(b.verdict === 'ours') - Number(a.verdict === 'ours') ||
    b.disk.size - a.disk.size ||
    compareNullable(a.disk.serial, b.disk.serial) ||
    compareNullable(a.disk.wwn, b.disk.wwn) ||
    compareText(a.disk.name, b.disk.name)
  );
}

export function chooseScratchDisk(candidates: ScratchCandidate[], allowlist: ScratchDiskId[]): ScratchChoice | null {
  const eligible: ScratchChoice[] = [];
  for (const disk of candidates) {
    const verdict = classifyScratchCandidate(disk, allowlist);
    if (verdict !== 'rejected') eligible.push({ disk, verdict });
  }
  return eligible.sort(byPreference)[0] ?? null;
}

// lsblk can pad identifiers; the hub trims its copies, so match on trimmed values.
const identifier = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((value) => value || null);

const LsblkOutput = z.object({
  blockdevices: z.array(
    z.object({
      name: z.string(),
      serial: identifier,
      wwn: identifier,
      size: z.number(),
      type: z.string(),
      rm: z.union([z.boolean(), z.enum(['0', '1'])]),
      mountpoints: z.array(z.string().nullable()),
      children: z.array(z.unknown()).optional(),
    }),
  ),
});

export function parseLsblkDisks(stdout: string): LsblkScratchDisk[] {
  return LsblkOutput.parse(JSON.parse(stdout)).blockdevices.map((device) => ({
    name: device.name,
    serial: device.serial,
    wwn: device.wwn,
    size: device.size,
    type: device.type,
    removable: device.rm === true || device.rm === '1',
    hasChildren: (device.children ?? []).length > 0,
    mountpoints: device.mountpoints.filter((mountpoint): mountpoint is string => mountpoint !== null),
  }));
}

const WipefsOutput = z.object({
  signatures: z.array(z.object({ type: z.string(), label: z.string().nullable().optional() })),
});

export function parseWipefsSignatures(stdout: string): DiskSignature[] {
  if (stdout.trim() === '') return [];
  return WipefsOutput.parse(JSON.parse(stdout)).signatures.map((signature) => ({
    type: signature.type,
    label: signature.label || null,
  }));
}

export interface ScratchBind {
  subdir: string;
  target: string;
}

export const SCRATCH_BINDS: readonly ScratchBind[] = [
  { subdir: 'docker', target: '/var/lib/docker' },
  { subdir: 'containerd', target: '/var/lib/containerd' },
  { subdir: 'models', target: '/models' },
];

export interface ScratchSystem {
  listDisks(): Promise<LsblkScratchDisk[]>;
  holders(name: string): Promise<string[]>;
  signatures(name: string): Promise<DiskSignature[]>;
  blkidFoundSignature(name: string): Promise<boolean>;
  scratchMountSource(): Promise<string | null>;
  mkfs(name: string): Promise<void>;
  mountScratch(name: string): Promise<void>;
  isBound(bind: ScratchBind, device: string): Promise<boolean>;
  bind(bind: ScratchBind): Promise<void>;
  stopDocker(): Promise<void>;
  unmountDockerTmpfs(): Promise<void>;
  startDocker(): Promise<void>;
  unmountBind(bind: ScratchBind): Promise<void>;
  unmountScratch(): Promise<void>;
  restoreDockerTmpfs(): Promise<void>;
}

// Own signal: a dispatch abort must not refuse a command inside the format or Docker window and strand it half done.
function ownSignal(): AbortSignal {
  return new AbortController().signal;
}

interface CheckedOptions {
  timeoutMs?: number;
  uninterruptible?: boolean;
}

async function runChecked(
  cmd: string,
  args: string[],
  { timeoutMs = 60_000, uninterruptible = false }: CheckedOptions = {},
) {
  const result = await run(cmd, args, {
    timeout_ms: timeoutMs,
    signal: uninterruptible ? ownSignal() : undefined,
  });
  if (result.exit_code !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} failed (exit=${result.exit_code}): ${result.stderr.trim()}`);
  }
  return result;
}

const FindmntOutput = z.object({
  filesystems: z.array(z.object({ source: z.string(), fstype: z.string(), target: z.string() })),
});

interface FindOptions {
  uninterruptible?: boolean;
  fstab?: boolean;
}

async function findMount(
  target: string,
  { uninterruptible = false, fstab = false }: FindOptions = {},
): Promise<{ source: string; fstype: string } | null> {
  const args = [...(fstab ? ['--fstab'] : []), '-J', '-o', 'SOURCE,FSTYPE,TARGET', '--mountpoint', target];
  const result = await run('findmnt', args, {
    timeout_ms: 10_000,
    quiet_nonzero: true,
    signal: uninterruptible ? ownSignal() : undefined,
  });
  // findmnt only exits 0 or 1: nothing mounted is silent, a real error comes with a message on stderr.
  if (result.exit_code === 1 && result.stderr.trim() === '') return null;
  if (result.exit_code !== 0) {
    throw new Error(`findmnt ${args.join(' ')} failed (exit=${result.exit_code}): ${result.stderr.trim()}`);
  }
  const { filesystems } = FindmntOutput.parse(JSON.parse(result.stdout));
  if (filesystems.length > 1) {
    const kind = fstab ? 'several fstab entries' : 'stacked mounts';
    throw new Error(`${target} has ${kind}: ${filesystems.map((entry) => entry.source).join(', ')}`);
  }
  return filesystems[0] ?? null;
}

export const systemScratch: ScratchSystem = {
  async listDisks() {
    const { stdout } = await runChecked('lsblk', ['-J', '-b', '-o', 'NAME,SERIAL,WWN,SIZE,TYPE,RM,MOUNTPOINTS']);
    return parseLsblkDisks(stdout);
  },
  async holders(name) {
    try {
      return await readdir(`/sys/block/${name}/holders`);
    } catch (error) {
      logger.warn('cannot read the holders of a disk, treating it as held', {
        disk: name,
        error: getErrorMessage(error),
      });
      // Fail closed: an unreadable holders dir must not look like "no holders".
      return ['unreadable'];
    }
  },
  async signatures(name) {
    const { stdout } = await runChecked('wipefs', ['--no-act', '--json', `/dev/${name}`]);
    return parseWipefsSignatures(stdout);
  },
  async blkidFoundSignature(name) {
    const result = await run('blkid', ['-p', `/dev/${name}`], { timeout_ms: 30_000, quiet_nonzero: true });
    if (result.exit_code === 0) return true;
    if (result.exit_code === 2 && result.stderr.trim() === '') return false;
    throw new Error(`blkid -p /dev/${name} failed (exit=${result.exit_code}): ${result.stderr.trim()}`);
  },
  async scratchMountSource() {
    const mount = await findMount(SCRATCH_MOUNT);
    return mount ? mount.source.replace(/^\/dev\//, '') : null;
  },
  async mkfs(name) {
    // No -f: mkfs.xfs refuses to overwrite a filesystem it detects, a last guard against a wrong disk.
    // -K: the wipe left the disk deallocated, and a slow mkfs risks an interruption that leaves an unmountable disk.
    await runChecked('mkfs.xfs', ['-K', '-L', SCRATCH_LABEL, `/dev/${name}`], {
      timeoutMs: 120_000,
      uninterruptible: true,
    });
  },
  async mountScratch(name) {
    await mkdir(SCRATCH_MOUNT, { recursive: true });
    await runChecked('mount', ['-t', 'xfs', `/dev/${name}`, SCRATCH_MOUNT], { uninterruptible: true });
  },
  async isBound(bind, device) {
    const mount = await findMount(bind.target);
    return mount?.source === `/dev/${device}[/${bind.subdir}]`;
  },
  async bind(bind) {
    const source = `${SCRATCH_MOUNT}/${bind.subdir}`;
    await mkdir(source, { recursive: true });
    await mkdir(bind.target, { recursive: true });
    await runChecked('mount', ['--bind', source, bind.target], { uninterruptible: true });
  },
  async stopDocker() {
    await runChecked('systemctl', ['stop', 'docker.socket', 'docker.service', 'containerd.service'], {
      timeoutMs: 120_000,
      uninterruptible: true,
    });
  },
  async unmountDockerTmpfs() {
    const mount = await findMount('/var/lib/docker', { uninterruptible: true });
    if (mount?.fstype === 'tmpfs') {
      await runChecked('umount', ['/var/lib/docker'], { uninterruptible: true });
    }
  },
  async startDocker() {
    await runChecked('systemctl', ['start', 'containerd.service', 'docker.service'], {
      timeoutMs: 120_000,
      uninterruptible: true,
    });
  },
  async unmountBind(bind) {
    await runChecked('umount', [bind.target], { uninterruptible: true });
  },
  async unmountScratch() {
    await runChecked('umount', [SCRATCH_MOUNT], { uninterruptible: true });
  },
  async restoreDockerTmpfs() {
    const entry = await findMount('/var/lib/docker', { uninterruptible: true, fstab: true });
    if (entry === null) return;
    if ((await findMount('/var/lib/docker', { uninterruptible: true })) !== null) return;
    await runChecked('mount', ['/var/lib/docker'], { uninterruptible: true });
  },
};

function checkpoint(signal: AbortSignal | undefined, task: string, before: string): void {
  if (signal?.aborted) throw new Error(`${task} aborted before ${before}`);
}

async function ensureBinds(system: ScratchSystem, device: string, signal: AbortSignal | undefined): Promise<void> {
  const missing: ScratchBind[] = [];
  for (const bind of SCRATCH_BINDS) {
    if (!(await system.isBound(bind, device))) missing.push(bind);
  }
  if (missing.length === 0) return;
  checkpoint(signal, PREPARE_TASK, 'stopping docker');
  try {
    await system.stopDocker();
    await system.unmountDockerTmpfs();
    for (const bind of missing) {
      await system.bind(bind);
    }
  } catch (error) {
    // Best effort: restart Docker so a failed step does not leave it stopped, without replacing the original error.
    await system.startDocker().catch((restartError: unknown) => {
      logger.error('docker did not restart after scratch setup failed', { error: getErrorMessage(restartError) });
    });
    throw error;
  }
  await system.startDocker();
}

async function mountChoice(system: ScratchSystem, { disk, verdict }: ScratchChoice): Promise<void> {
  try {
    await system.mountScratch(disk.name);
  } catch (error) {
    if (verdict !== 'ours') throw error;
    const reason = getErrorMessage(error);
    throw new Error(
      `${SCRATCH_LABEL} disk ${disk.name} cannot be mounted (${reason}); deprovision the device to wipe it again`,
      { cause: error },
    );
  }
}

function scratchOutput(disk: LsblkScratchDisk, reused: boolean): PrepareScratchOutput {
  return { device: disk.name, serial: disk.serial, wwn: disk.wwn, size_bytes: disk.size, reused };
}

let queue: Promise<unknown> = Promise.resolve();

function exclusively<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task);
  queue = result.catch(() => undefined);
  return result;
}

export function prepareScratch(
  input: PrepareScratchInput,
  system: ScratchSystem = systemScratch,
  signal?: AbortSignal,
): Promise<PrepareScratchOutput> {
  return exclusively(() => prepareScratchExclusively(input, system, signal));
}

async function releaseScratchExclusively(system: ScratchSystem, signal: AbortSignal | undefined): Promise<void> {
  const device = await system.scratchMountSource();
  if (device === null) return;
  const bound: ScratchBind[] = [];
  for (const bind of [...SCRATCH_BINDS].reverse()) {
    if (await system.isBound(bind, device)) bound.push(bind);
  }
  checkpoint(signal, RELEASE_TASK, 'stopping docker');
  logger.info('releasing the scratch disk', { disk: device });
  try {
    await system.stopDocker();
    for (const bind of bound) {
      await system.unmountBind(bind);
    }
    await system.unmountScratch();
    await system.restoreDockerTmpfs();
  } catch (error) {
    throw new Error(`could not release the scratch disk: ${getErrorMessage(error)}`, { cause: error });
  }
  await system.startDocker().catch((startError: unknown) => {
    logger.error('docker did not start again after the scratch disk was released', {
      error: getErrorMessage(startError),
    });
  });
}

export function releaseScratch(system: ScratchSystem = systemScratch, signal?: AbortSignal): Promise<void> {
  return exclusively(() => releaseScratchExclusively(system, signal));
}

async function prepareScratchExclusively(
  input: PrepareScratchInput,
  system: ScratchSystem,
  signal: AbortSignal | undefined,
): Promise<PrepareScratchOutput> {
  checkpoint(signal, PREPARE_TASK, 'probing the disks');
  const disks = await system.listDisks();
  const allowlist = unambiguousEntries(input.allowlist, disks);
  const pool = disks.filter(
    (disk) => disk.type === 'disk' && NVME_NAMESPACE.test(disk.name) && onAllowlist(disk, allowlist),
  );
  const candidates: ScratchCandidate[] = [];
  for (const disk of pool) {
    candidates.push({
      ...disk,
      holders: await system.holders(disk.name),
      signatures: await system.signatures(disk.name),
      blkidFoundSignature: await system.blkidFoundSignature(disk.name),
    });
  }

  const mountedFrom = await system.scratchMountSource();
  if (mountedFrom !== null) {
    const mounted = candidates.find((disk) => disk.name === mountedFrom);
    const settled = mounted ? { ...mounted, mountpoints: [] } : undefined;
    if (!settled || classifyScratchCandidate(settled, allowlist) !== 'ours') {
      throw new Error(
        `${SCRATCH_MOUNT} is mounted from ${mountedFrom}, which is not an allowlisted ${SCRATCH_LABEL} disk`,
      );
    }
    await ensureBinds(system, settled.name, signal);
    return scratchOutput(settled, true);
  }

  const choice = chooseScratchDisk(candidates, allowlist);
  if (!choice) {
    throw new Error('no empty disk for scratch');
  }
  if (choice.verdict === 'blank') {
    checkpoint(signal, PREPARE_TASK, 'mkfs');
    await system.mkfs(choice.disk.name);
  }
  await mountChoice(system, choice);
  await ensureBinds(system, choice.disk.name, signal);
  return scratchOutput(choice.disk, choice.verdict === 'ours');
}

export function registerPrepareScratch(): void {
  registerOperation('storage.prepareScratch', (input, ctx) => prepareScratch(input, systemScratch, ctx.signal));
}
