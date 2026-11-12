import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { run, RunResult } from '../../../exec';
import type { releaseScratch } from '../prepare-scratch';

const runMock = vi.fn<typeof run>();
vi.mock('../../../exec', () => ({ run: (...args: Parameters<typeof run>) => runMock(...args) }));

const releaseMock = vi.fn<typeof releaseScratch>();
vi.mock('../prepare-scratch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../prepare-scratch')>()),
  releaseScratch: (...args: Parameters<typeof releaseScratch>) => releaseMock(...args),
}));

import { clearOperationsForTests, getHandler } from '../../../dispatch/registry';
import { systemScratch } from '../prepare-scratch';
import { registerUnmounter } from '../unmount';

const ctx = {
  work_id: 'test',
  job_id: 'test',
  signal: new AbortController().signal,
  resultDelivered: Promise.resolve(),
  reportProgress: () => {},
  emit: () => Promise.resolve(),
};

function ok(stdout = '', exit_code = 0, stderr = ''): RunResult {
  return { stdout, stderr, exit_code, duration_ms: 1 };
}

function commands(): string[] {
  return runMock.mock.calls.map(([cmd, args]) => [cmd, ...(args ?? [])].join(' '));
}

async function unmount(): Promise<unknown> {
  return getHandler('storage.unmountDisks')?.handler({}, ctx);
}

beforeEach(() => {
  runMock.mockReset();
  releaseMock.mockReset();
  releaseMock.mockResolvedValue(undefined);
  clearOperationsForTests();
  registerUnmounter();
});

describe('storage.unmountDisks', () => {
  it('releases the scratch disk with the dispatch signal before it lists the mounts', async () => {
    const events: string[] = [];
    releaseMock.mockImplementation(async () => {
      events.push('releaseScratch');
    });
    runMock.mockImplementation((cmd) => {
      events.push(cmd);
      return Promise.resolve(ok(JSON.stringify({ blockdevices: [] })));
    });

    await unmount();

    expect(events).toEqual(['releaseScratch', 'lsblk']);
    expect(releaseMock.mock.calls[0]?.[0]).toBe(systemScratch);
    expect(releaseMock.mock.calls[0]?.[1]).toBe(ctx.signal);
  });

  it('fails without listing or unmounting anything when the scratch disk cannot be released', async () => {
    const failure = new Error('could not release the scratch disk: umount /models failed (exit=32): busy');
    releaseMock.mockRejectedValue(failure);

    await expect(unmount()).rejects.toBe(failure);

    expect(runMock).not.toHaveBeenCalled();
  });

  it('goes on to unmount what lsblk lists, longest path first', async () => {
    const lsblk = {
      blockdevices: [
        {
          name: 'nvme0n1',
          mountpoints: ['/mnt', null],
          children: [{ name: 'nvme0n1p1', mountpoints: ['/mnt/data'] }],
        },
      ],
    };
    runMock.mockImplementation((cmd) => Promise.resolve(cmd === 'lsblk' ? ok(JSON.stringify(lsblk)) : ok()));

    await expect(unmount()).resolves.toEqual({ unmounted_paths: ['/mnt/data', '/mnt'] });

    expect(commands().slice(1)).toEqual([
      'mountpoint -q /mnt/data',
      'umount /mnt/data',
      'mountpoint -q /mnt',
      'umount /mnt',
    ]);
  });
});
