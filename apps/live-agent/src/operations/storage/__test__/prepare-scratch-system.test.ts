import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { run, RunResult } from '../../../exec';

const runMock = vi.fn<typeof run>();
vi.mock('../../../exec', () => ({ run: (...args: Parameters<typeof run>) => runMock(...args) }));

const readdirMock = vi.fn();
const mkdirMock = vi.fn();
vi.mock('node:fs/promises', () => ({
  mkdir: (...args: unknown[]) => mkdirMock(...args),
  readdir: (...args: unknown[]) => readdirMock(...args),
}));

import { clearOperationsForTests, getHandler } from '../../../dispatch/registry';
import { type BufferedEntry, setLogSink } from '../../../logger';
import { registerPrepareScratch, SCRATCH_LABEL, systemScratch } from '../prepare-scratch';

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

function mounted(source: string, fstype = 'xfs', target = '/scratch'): RunResult {
  return ok(JSON.stringify({ filesystems: [{ source, fstype, target }] }));
}

interface Call {
  command: string;
  timeout: number | undefined;
  ownSignal: boolean;
}

function calls(): Call[] {
  return runMock.mock.calls.map(([cmd, args, opts]) => ({
    command: [cmd, ...(args ?? [])].join(' '),
    timeout: opts?.timeout_ms,
    ownSignal: opts?.signal !== undefined && !opts.signal.aborted,
  }));
}

function commands(): string[] {
  return calls().map((call) => call.command);
}

function captureLogs(): BufferedEntry[] {
  const entries: BufferedEntry[] = [];
  setLogSink((entry) => entries.push(entry));
  return entries;
}

function findmnt(target: string): string {
  return `findmnt -J -o SOURCE,FSTYPE,TARGET --mountpoint ${target}`;
}

function fstabFindmnt(target: string): string {
  return `findmnt --fstab -J -o SOURCE,FSTYPE,TARGET --mountpoint ${target}`;
}

const DOCKER_BIND = { subdir: 'docker', target: '/var/lib/docker' };

interface Step {
  name: string;
  act: () => Promise<unknown>;
  replies: RunResult[];
  expected: Call[];
}

const STEPS: Step[] = [
  {
    name: 'listDisks',
    act: () => systemScratch.listDisks(),
    replies: [ok(JSON.stringify({ blockdevices: [] }))],
    expected: [
      { command: 'lsblk -J -b -o NAME,SERIAL,WWN,SIZE,TYPE,RM,MOUNTPOINTS', timeout: 60_000, ownSignal: false },
    ],
  },
  {
    name: 'signatures',
    act: () => systemScratch.signatures('nvme1n1'),
    replies: [ok()],
    expected: [{ command: 'wipefs --no-act --json /dev/nvme1n1', timeout: 60_000, ownSignal: false }],
  },
  {
    name: 'blkidFoundSignature',
    act: () => systemScratch.blkidFoundSignature('nvme1n1'),
    replies: [ok()],
    expected: [{ command: 'blkid -p /dev/nvme1n1', timeout: 30_000, ownSignal: false }],
  },
  {
    name: 'scratchMountSource',
    act: () => systemScratch.scratchMountSource(),
    replies: [ok('', 1)],
    expected: [{ command: findmnt('/scratch'), timeout: 10_000, ownSignal: false }],
  },
  {
    name: 'isBound',
    act: () => systemScratch.isBound(DOCKER_BIND, 'nvme1n1'),
    replies: [ok('', 1)],
    expected: [{ command: findmnt('/var/lib/docker'), timeout: 10_000, ownSignal: false }],
  },
  {
    name: 'mkfs',
    act: () => systemScratch.mkfs('nvme1n1'),
    replies: [ok()],
    expected: [{ command: `mkfs.xfs -K -L ${SCRATCH_LABEL} /dev/nvme1n1`, timeout: 120_000, ownSignal: true }],
  },
  {
    name: 'mountScratch',
    act: () => systemScratch.mountScratch('nvme1n1'),
    replies: [ok()],
    expected: [{ command: 'mount -t xfs /dev/nvme1n1 /scratch', timeout: 60_000, ownSignal: true }],
  },
  {
    name: 'stopDocker',
    act: () => systemScratch.stopDocker(),
    replies: [ok()],
    expected: [
      {
        command: 'systemctl stop docker.socket docker.service containerd.service',
        timeout: 120_000,
        ownSignal: true,
      },
    ],
  },
  {
    name: 'unmountDockerTmpfs',
    act: () => systemScratch.unmountDockerTmpfs(),
    replies: [mounted('tmpfs', 'tmpfs', '/var/lib/docker'), ok()],
    expected: [
      { command: findmnt('/var/lib/docker'), timeout: 10_000, ownSignal: true },
      { command: 'umount /var/lib/docker', timeout: 60_000, ownSignal: true },
    ],
  },
  {
    name: 'bind',
    act: () => systemScratch.bind(DOCKER_BIND),
    replies: [ok()],
    expected: [{ command: 'mount --bind /scratch/docker /var/lib/docker', timeout: 60_000, ownSignal: true }],
  },
  {
    name: 'startDocker',
    act: () => systemScratch.startDocker(),
    replies: [ok()],
    expected: [{ command: 'systemctl start containerd.service docker.service', timeout: 120_000, ownSignal: true }],
  },
  {
    name: 'unmountBind',
    act: () => systemScratch.unmountBind({ subdir: 'models', target: '/models' }),
    replies: [ok()],
    expected: [{ command: 'umount /models', timeout: 60_000, ownSignal: true }],
  },
  {
    name: 'unmountScratch',
    act: () => systemScratch.unmountScratch(),
    replies: [ok()],
    expected: [{ command: 'umount /scratch', timeout: 60_000, ownSignal: true }],
  },
  {
    name: 'restoreDockerTmpfs',
    act: () => systemScratch.restoreDockerTmpfs(),
    replies: [mounted('tmpfs', 'tmpfs', '/var/lib/docker'), ok('', 1), ok()],
    expected: [
      { command: fstabFindmnt('/var/lib/docker'), timeout: 10_000, ownSignal: true },
      { command: findmnt('/var/lib/docker'), timeout: 10_000, ownSignal: true },
      { command: 'mount /var/lib/docker', timeout: 60_000, ownSignal: true },
    ],
  },
];

const FINDMNT_READS: [string, () => Promise<unknown>][] = [
  ['scratchMountSource', () => systemScratch.scratchMountSource()],
  ['isBound', () => systemScratch.isBound(DOCKER_BIND, 'nvme1n1')],
  ['unmountDockerTmpfs', () => systemScratch.unmountDockerTmpfs()],
  ['restoreDockerTmpfs', () => systemScratch.restoreDockerTmpfs()],
];

const BAD_FINDMNT_REPLIES: [string, RunResult][] = [
  ['fails with a message', ok('', 1, "findmnt: can't read /proc/self/mountinfo")],
  ['exits with another code', ok('', 2)],
  ['is killed', ok('', -1)],
  [
    'lists stacked mounts',
    ok(
      JSON.stringify({
        filesystems: [
          { source: 'tmpfs', fstype: 'tmpfs', target: '/var/lib/docker' },
          { source: '/dev/nvme1n1[/docker]', fstype: 'xfs', target: '/var/lib/docker' },
        ],
      }),
    ),
  ],
  ['prints something that is not JSON', ok('not json')],
  ['prints an unexpected shape', ok(JSON.stringify({ filesystems: [{ source: 5 }] }))],
];

beforeEach(() => {
  runMock.mockReset();
  readdirMock.mockReset();
  mkdirMock.mockReset();
  mkdirMock.mockResolvedValue(undefined);
});

afterEach(() => {
  setLogSink(null);
});

describe('the commands of every step', () => {
  it.each(STEPS)('runs the commands of $name', async ({ act, replies, expected }) => {
    for (const reply of replies) runMock.mockResolvedValueOnce(reply);

    await act();

    expect(calls()).toEqual(expected);
  });
});

describe('systemScratch.listDisks', () => {
  it('reads from lsblk the columns the disk parser needs', async () => {
    const device = {
      name: 'nvme1n1',
      serial: 'S1',
      wwn: 'eui.1',
      size: 3_840_000_000_000,
      type: 'disk',
      rm: false,
      mountpoints: [null],
    };
    runMock.mockResolvedValue(ok(JSON.stringify({ blockdevices: [device] })));

    await expect(systemScratch.listDisks()).resolves.toEqual([
      {
        name: 'nvme1n1',
        serial: 'S1',
        wwn: 'eui.1',
        size: 3_840_000_000_000,
        type: 'disk',
        removable: false,
        hasChildren: false,
        mountpoints: [],
      },
    ]);
  });

  it('throws when lsblk fails', async () => {
    runMock.mockResolvedValue(ok('', 1, 'lsblk: broken'));

    await expect(systemScratch.listDisks()).rejects.toThrow('failed (exit=1): lsblk: broken');
  });
});

describe('systemScratch.holders', () => {
  it('lists what holds the disk', async () => {
    readdirMock.mockResolvedValue(['md0']);

    await expect(systemScratch.holders('nvme1n1')).resolves.toEqual(['md0']);
    expect(readdirMock).toHaveBeenCalledWith('/sys/block/nvme1n1/holders');
  });

  it('reads an empty holders directory as no holders', async () => {
    readdirMock.mockResolvedValue([]);

    await expect(systemScratch.holders('nvme1n1')).resolves.toEqual([]);
  });

  it('reports a holder and logs why when the directory cannot be read', async () => {
    const entries = captureLogs();
    readdirMock.mockRejectedValue(new Error('EACCES: permission denied'));

    const holders = await systemScratch.holders('nvme1n1');

    expect(holders.length).toBeGreaterThan(0);
    expect(entries).toContainEqual(
      expect.objectContaining({ log_level: 'warn', message: expect.stringContaining('EACCES: permission denied') }),
    );
  });
});

describe('systemScratch.signatures', () => {
  it('reads the signatures wipefs lists', async () => {
    runMock.mockResolvedValue(ok(JSON.stringify({ signatures: [{ type: 'xfs', label: SCRATCH_LABEL }] })));

    await expect(systemScratch.signatures('nvme1n1')).resolves.toEqual([{ type: 'xfs', label: SCRATCH_LABEL }]);
  });

  it('reads the empty list that Ubuntu prints for a blank disk as no signatures', async () => {
    runMock.mockResolvedValue(ok('{"signatures": []}'));

    await expect(systemScratch.signatures('nvme1n1')).resolves.toEqual([]);
  });

  it('throws when wipefs fails', async () => {
    runMock.mockResolvedValue(ok('', 1, 'wipefs: cannot open'));

    await expect(systemScratch.signatures('nvme1n1')).rejects.toThrow('failed (exit=1): wipefs: cannot open');
  });
});

describe('systemScratch.blkidFoundSignature', () => {
  it.each([
    [0, true],
    [2, false],
  ])('reads a blkid exit of %i without a message as found=%s', async (exit, found) => {
    runMock.mockResolvedValue(ok('', exit));

    await expect(systemScratch.blkidFoundSignature('nvme1n1')).resolves.toBe(found);
  });

  it('throws on a blkid exit of 2 that comes with a message, because the disk could not be read', async () => {
    runMock.mockResolvedValue(ok('', 2, 'blkid: error: /dev/nvme1n1: No such device or address'));

    await expect(systemScratch.blkidFoundSignature('nvme1n1')).rejects.toThrow('No such device or address');
  });

  it.each([1, 4, 8])('throws on a blkid exit of %i instead of reading the disk as blank', async (exit) => {
    runMock.mockResolvedValue(ok('', exit, 'blkid: failed'));

    await expect(systemScratch.blkidFoundSignature('nvme1n1')).rejects.toThrow(`exit=${exit}`);
  });
});

describe('systemScratch.scratchMountSource', () => {
  it('names the device mounted at /scratch without /dev/', async () => {
    runMock.mockResolvedValue(mounted('/dev/nvme1n1'));

    await expect(systemScratch.scratchMountSource()).resolves.toBe('nvme1n1');
  });

  it('keeps the subdirectory of a bind whole so that it matches no disk', async () => {
    runMock.mockResolvedValue(mounted('/dev/nvme1n1[/data]'));

    await expect(systemScratch.scratchMountSource()).resolves.toBe('nvme1n1[/data]');
  });

  it('reports no source when findmnt exits 1 without a message', async () => {
    runMock.mockResolvedValue(ok('', 1));

    await expect(systemScratch.scratchMountSource()).resolves.toBeNull();
  });
});

describe('systemScratch.mkfs', () => {
  it('throws when mkfs.xfs refuses the disk', async () => {
    runMock.mockResolvedValue(ok('', 1, 'mkfs.xfs: /dev/nvme1n1 appears to contain an existing filesystem'));

    await expect(systemScratch.mkfs('nvme1n1')).rejects.toThrow('appears to contain an existing filesystem');
  });
});

describe('systemScratch.mountScratch', () => {
  it('creates /scratch before it mounts the disk', async () => {
    runMock.mockResolvedValue(ok());

    await systemScratch.mountScratch('nvme1n1');

    expect(mkdirMock).toHaveBeenCalledWith('/scratch', { recursive: true });
  });

  it('throws when mount fails', async () => {
    runMock.mockResolvedValue(ok('', 32, 'mount: wrong fs type'));

    await expect(systemScratch.mountScratch('nvme1n1')).rejects.toThrow('failed (exit=32): mount: wrong fs type');
  });
});

describe('systemScratch.isBound', () => {
  it.each([
    [true, 'a bind of its scratch subdirectory', mounted('/dev/nvme1n1[/docker]', 'xfs', '/var/lib/docker')],
    [false, 'a bind of the same subdirectory of another disk', mounted('/dev/nvme2n1[/docker]')],
    [false, 'a bind of the same subdirectory of a partition', mounted('/dev/nvme1n1p1[/docker]')],
    [false, 'a bind of another subdirectory', mounted('/dev/nvme1n1[/models]')],
    [false, 'the whole scratch filesystem', mounted('/dev/nvme1n1')],
    [false, 'the tmpfs the live OS mounts there', mounted('tmpfs', 'tmpfs', '/var/lib/docker')],
    [false, 'nothing', ok('', 1)],
  ])('reports bound=%s when findmnt finds %s', async (bound, _found, reply) => {
    runMock.mockResolvedValue(reply);

    await expect(systemScratch.isBound(DOCKER_BIND, 'nvme1n1')).resolves.toBe(bound);
  });
});

describe('systemScratch.bind', () => {
  it('creates the source and the target before it bind mounts', async () => {
    runMock.mockResolvedValue(ok());

    await systemScratch.bind(DOCKER_BIND);

    expect(mkdirMock).toHaveBeenCalledWith('/scratch/docker', { recursive: true });
    expect(mkdirMock).toHaveBeenCalledWith('/var/lib/docker', { recursive: true });
  });
});

describe('systemScratch.unmountDockerTmpfs', () => {
  it.each([
    [true, 'the tmpfs the live OS mounts there', mounted('tmpfs', 'tmpfs', '/var/lib/docker')],
    [true, 'a tmpfs whatever its source is called', mounted('shm', 'tmpfs', '/var/lib/docker')],
    [false, 'a bind of scratch', mounted('/dev/nvme1n1[/docker]', 'xfs', '/var/lib/docker')],
    [false, 'a source called tmpfs on another filesystem type', mounted('tmpfs', 'overlay', '/var/lib/docker')],
    [false, 'nothing', ok('', 1)],
  ])('reports unmounts=%s when findmnt finds %s', async (unmounts, _mounted, reply) => {
    runMock.mockResolvedValueOnce(reply).mockResolvedValueOnce(ok());

    await systemScratch.unmountDockerTmpfs();

    expect(commands().includes('umount /var/lib/docker')).toBe(unmounts);
  });
});

describe('systemScratch.unmountBind and unmountScratch', () => {
  it.each([
    ['unmountBind', () => systemScratch.unmountBind(DOCKER_BIND)],
    ['unmountScratch', () => systemScratch.unmountScratch()],
  ])('%s throws with the message of an umount that is busy', async (_name, act) => {
    runMock.mockResolvedValue(ok('', 32, 'umount: target is busy.'));

    await expect(act()).rejects.toThrow('failed (exit=32): umount: target is busy.');
  });
});

describe('systemScratch.restoreDockerTmpfs', () => {
  it('mounts /var/lib/docker from fstab when nothing is mounted there', async () => {
    runMock
      .mockResolvedValueOnce(mounted('tmpfs', 'tmpfs', '/var/lib/docker'))
      .mockResolvedValueOnce(ok('', 1))
      .mockResolvedValueOnce(ok());

    await systemScratch.restoreDockerTmpfs();

    expect(commands()).toEqual([fstabFindmnt('/var/lib/docker'), findmnt('/var/lib/docker'), 'mount /var/lib/docker']);
  });

  it('leaves /var/lib/docker alone when fstab has no entry for it', async () => {
    runMock.mockResolvedValueOnce(ok('', 1));

    await systemScratch.restoreDockerTmpfs();

    expect(commands()).toEqual([fstabFindmnt('/var/lib/docker')]);
  });

  it('leaves /var/lib/docker alone when something is already mounted there', async () => {
    runMock
      .mockResolvedValueOnce(mounted('tmpfs', 'tmpfs', '/var/lib/docker'))
      .mockResolvedValueOnce(mounted('tmpfs', 'tmpfs', '/var/lib/docker'));

    await systemScratch.restoreDockerTmpfs();

    expect(commands()).toEqual([fstabFindmnt('/var/lib/docker'), findmnt('/var/lib/docker')]);
  });

  it('throws when mount fails', async () => {
    runMock
      .mockResolvedValueOnce(mounted('tmpfs', 'tmpfs', '/var/lib/docker'))
      .mockResolvedValueOnce(ok('', 1))
      .mockResolvedValueOnce(ok('', 32, 'mount: /var/lib/docker: wrong fs type'));

    await expect(systemScratch.restoreDockerTmpfs()).rejects.toThrow(
      'failed (exit=32): mount: /var/lib/docker: wrong fs type',
    );
  });

  it('does not mount when it cannot tell what is mounted there now', async () => {
    runMock
      .mockResolvedValueOnce(mounted('tmpfs', 'tmpfs', '/var/lib/docker'))
      .mockResolvedValueOnce(ok('', 2, 'findmnt: failed'));

    await expect(systemScratch.restoreDockerTmpfs()).rejects.toThrow('failed (exit=2): findmnt: failed');

    expect(commands()).toEqual([fstabFindmnt('/var/lib/docker'), findmnt('/var/lib/docker')]);
  });

  it('names several fstab entries for the same target', async () => {
    runMock.mockResolvedValueOnce(
      ok(
        JSON.stringify({
          filesystems: [
            { source: 'tmpfs', fstype: 'tmpfs', target: '/var/lib/docker' },
            { source: '/dev/sda3', fstype: 'ext4', target: '/var/lib/docker' },
          ],
        }),
      ),
    );

    await expect(systemScratch.restoreDockerTmpfs()).rejects.toThrow(
      '/var/lib/docker has several fstab entries: tmpfs, /dev/sda3',
    );

    expect(commands()).toEqual([fstabFindmnt('/var/lib/docker')]);
  });
});

describe.each(FINDMNT_READS)('%s reading findmnt', (_name, act) => {
  it.each(BAD_FINDMNT_REPLIES)('throws when findmnt %s', async (_what, reply) => {
    runMock.mockResolvedValueOnce(reply);

    await expect(act()).rejects.toThrow();
  });
});

describe('systemScratch.findmnt failures', () => {
  it('surfaces the message of a findmnt that failed', async () => {
    runMock.mockResolvedValue(ok('', 1, "findmnt: can't read /proc/self/mountinfo"));

    await expect(systemScratch.scratchMountSource()).rejects.toThrow("failed (exit=1): findmnt: can't read");
  });

  it('names the stacked mounts of a target', async () => {
    runMock.mockResolvedValue(
      ok(
        JSON.stringify({
          filesystems: [
            { source: 'tmpfs', fstype: 'tmpfs', target: '/scratch' },
            { source: '/dev/nvme1n1', fstype: 'xfs', target: '/scratch' },
          ],
        }),
      ),
    );

    await expect(systemScratch.scratchMountSource()).rejects.toThrow(
      '/scratch has stacked mounts: tmpfs, /dev/nvme1n1',
    );
  });

  it('does not run umount when it cannot tell what is mounted', async () => {
    runMock.mockResolvedValue(ok('', 2));

    await expect(systemScratch.unmountDockerTmpfs()).rejects.toThrow();

    expect(commands()).toEqual([findmnt('/var/lib/docker')]);
  });
});

describe('storage.prepareScratch handler', () => {
  it('stops before running any command when the dispatch is already aborted', async () => {
    clearOperationsForTests();
    registerPrepareScratch();
    const controller = new AbortController();
    controller.abort();

    const registration = getHandler('storage.prepareScratch');

    await expect(registration?.handler({ allowlist: [] }, { ...ctx, signal: controller.signal })).rejects.toThrow(
      'aborted before probing the disks',
    );
    expect(runMock).not.toHaveBeenCalled();
  });

  it('runs prepareScratch against the real system layer', async () => {
    clearOperationsForTests();
    registerPrepareScratch();
    runMock.mockImplementation((cmd) =>
      Promise.resolve(cmd === 'lsblk' ? ok(JSON.stringify({ blockdevices: [] })) : ok('', 1)),
    );

    const registration = getHandler('storage.prepareScratch');

    await expect(registration?.handler({ allowlist: [] }, ctx)).rejects.toThrow('no empty disk for scratch');
    expect(commands()).toEqual(['lsblk -J -b -o NAME,SERIAL,WWN,SIZE,TYPE,RM,MOUNTPOINTS', findmnt('/scratch')]);
  });
});
