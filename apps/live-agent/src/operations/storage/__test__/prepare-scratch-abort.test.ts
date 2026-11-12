import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dispatchContext } from '../../../dispatch/context';
import { CommandAborted } from '../../../exec';
import { systemScratch } from '../prepare-scratch';

let workDir: string;

interface Stub {
  output?: string;
  body?: string[];
  sleepSeconds?: number;
}

async function stub(name: string, { output = '', body = [], sleepSeconds = 0 }: Stub = {}): Promise<void> {
  const path = join(workDir, name);
  const script = ['#!/bin/sh', `sleep ${sleepSeconds}`, `echo "${name} $*" >> "${workDir}/calls.log"`];
  if (output !== '') script.push(`echo '${output}'`);
  await writeFile(path, `${[...script, ...body].join('\n')}\n`);
  await chmod(path, 0o755);
}

async function recorded(): Promise<string[]> {
  const log = await readFile(join(workDir, 'calls.log'), 'utf8').catch(() => '');
  return log.split('\n').filter((line) => line !== '');
}

function dispatched(signal: AbortSignal) {
  return { signal, operation: 'storage.prepareScratch', job_id: 'j-1', work_id: 'w-1' };
}

interface Scenario {
  name: string;
  stubs: Record<string, Stub>;
  act: () => Promise<unknown>;
  expected: string[];
}

const TMPFS = JSON.stringify({ filesystems: [{ source: 'tmpfs', fstype: 'tmpfs', target: '/var/lib/docker' }] });

const FSTAB_ONLY: Stub = { body: [`case "$*" in *--fstab*) echo '${TMPFS}';; *) exit 1;; esac`] };

const SCENARIOS: Scenario[] = [
  {
    name: 'stopDocker',
    stubs: { systemctl: {} },
    act: () => systemScratch.stopDocker(),
    expected: ['systemctl stop docker.socket docker.service containerd.service'],
  },
  {
    name: 'startDocker',
    stubs: { systemctl: {} },
    act: () => systemScratch.startDocker(),
    expected: ['systemctl start containerd.service docker.service'],
  },
  {
    name: 'mkfs',
    stubs: { 'mkfs.xfs': {} },
    act: () => systemScratch.mkfs('nvme1n1'),
    expected: ['mkfs.xfs -K -L brokkr-scr /dev/nvme1n1'],
  },
  {
    name: 'unmountDockerTmpfs',
    stubs: { findmnt: { output: TMPFS }, umount: {} },
    act: () => systemScratch.unmountDockerTmpfs(),
    expected: ['findmnt -J -o SOURCE,FSTYPE,TARGET --mountpoint /var/lib/docker', 'umount /var/lib/docker'],
  },
  {
    name: 'unmountBind',
    stubs: { umount: {} },
    act: () => systemScratch.unmountBind({ subdir: 'models', target: '/models' }),
    expected: ['umount /models'],
  },
  {
    name: 'unmountScratch',
    stubs: { umount: {} },
    act: () => systemScratch.unmountScratch(),
    expected: ['umount /scratch'],
  },
  {
    name: 'restoreDockerTmpfs',
    stubs: { findmnt: FSTAB_ONLY, mount: {} },
    act: () => systemScratch.restoreDockerTmpfs(),
    expected: [
      'findmnt --fstab -J -o SOURCE,FSTYPE,TARGET --mountpoint /var/lib/docker',
      'findmnt -J -o SOURCE,FSTYPE,TARGET --mountpoint /var/lib/docker',
      'mount /var/lib/docker',
    ],
  },
];

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'prepare-scratch-abort-'));
  vi.stubEnv('PATH', `${workDir}:/usr/bin:/bin`);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(workDir, { recursive: true, force: true });
});

describe('systemScratch under a dispatch abort, with the real exec layer', () => {
  it.each(SCENARIOS)(
    'runs $name although the dispatch signal has already aborted',
    async ({ stubs, act, expected }) => {
      for (const [name, options] of Object.entries(stubs)) await stub(name, options);
      const dispatch = new AbortController();
      dispatch.abort();

      await dispatchContext.run(dispatched(dispatch.signal), act);

      expect(await recorded()).toEqual(expected);
    },
  );

  it('lets a running docker stop finish when the dispatch signal aborts mid-run', async () => {
    await stub('systemctl', { sleepSeconds: 0.3 });
    const dispatch = new AbortController();
    const running = dispatchContext.run(dispatched(dispatch.signal), () => systemScratch.stopDocker());
    setTimeout(() => dispatch.abort(), 50);

    await running;

    expect(await recorded()).toEqual(['systemctl stop docker.socket docker.service containerd.service']);
  });

  it('still refuses to probe the disks once the dispatch signal has aborted', async () => {
    await stub('lsblk');
    const dispatch = new AbortController();
    dispatch.abort();

    await expect(
      dispatchContext.run(dispatched(dispatch.signal), () => systemScratch.listDisks()),
    ).rejects.toBeInstanceOf(CommandAborted);
    expect(await recorded()).toEqual([]);
  });
});
