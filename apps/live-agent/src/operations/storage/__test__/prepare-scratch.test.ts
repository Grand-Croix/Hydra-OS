import { afterEach, describe, expect, it, vi } from 'vitest';

import { clearOperationsForTests, getHandler } from '../../../dispatch/registry';
import { type BufferedEntry, setLogSink } from '../../../logger';
import { registerStorageOperations } from '../index';
import {
  chooseScratchDisk,
  classifyScratchCandidate,
  MIN_SCRATCH_BYTES,
  parseLsblkDisks,
  parseWipefsSignatures,
  prepareScratch,
  releaseScratch,
  SCRATCH_BINDS,
  SCRATCH_LABEL,
  type ScratchBind,
  type ScratchCandidate,
  type ScratchSystem,
  unambiguousEntries,
} from '../prepare-scratch';

const ALLOW = [
  { serial: 'S1', wwn: null },
  { serial: null, wwn: 'eui.2' },
];

const OURS = { signatures: [{ type: 'xfs', label: SCRATCH_LABEL }], blkidFoundSignature: true };

function candidate(overrides: Partial<ScratchCandidate> = {}): ScratchCandidate {
  return {
    name: 'nvme1n1',
    serial: 'S1',
    wwn: 'eui.1',
    size: 3_840_000_000_000,
    type: 'disk',
    removable: false,
    hasChildren: false,
    mountpoints: [],
    holders: [],
    signatures: [],
    blkidFoundSignature: false,
    ...overrides,
  };
}

function allowing(...disks: ScratchCandidate[]): { serial: string | null; wwn: string | null }[] {
  return disks.map(({ serial, wwn }) => ({ serial, wwn }));
}

function lsblkDevice(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'nvme1n1',
    serial: 'S1',
    wwn: 'eui.1',
    size: 3_840_000_000_000,
    type: 'disk',
    rm: false,
    mountpoints: [null],
    ...overrides,
  };
}

function lsblkOutput(...devices: Record<string, unknown>[]): string {
  return JSON.stringify({ blockdevices: devices });
}

describe('SCRATCH_LABEL', () => {
  it('is brokkr-scr', () => {
    expect(SCRATCH_LABEL).toBe('brokkr-scr');
  });

  it('fits the 12 byte limit of an XFS label', () => {
    expect(Buffer.byteLength(SCRATCH_LABEL)).toBeLessThanOrEqual(12);
  });
});

describe('classifyScratchCandidate', () => {
  it('accepts a blank allowlisted NVMe disk', () => {
    expect(classifyScratchCandidate(candidate(), ALLOW)).toBe('blank');
  });

  it('matches the allowlist by WWN as well as serial', () => {
    expect(classifyScratchCandidate(candidate({ serial: 'OTHER', wwn: 'eui.2' }), ALLOW)).toBe('blank');
  });

  it('requires every identifier in an allowlist entry to match', () => {
    const sibling = candidate({ name: 'nvme0n2', serial: 'CTRL0', wwn: 'eui.ns2' });
    expect(classifyScratchCandidate(sibling, [{ serial: 'CTRL0', wwn: 'eui.ns1' }])).toBe('rejected');
  });

  it('never matches an entry with no identifiers', () => {
    expect(classifyScratchCandidate(candidate({ serial: null, wwn: null }), [{ serial: null, wwn: null }])).toBe(
      'rejected',
    );
    expect(unambiguousEntries([{ serial: null, wwn: null }], [candidate()])).toEqual([]);
  });

  it('recognises scratch left by an earlier boot', () => {
    const ours = candidate(OURS);
    expect(classifyScratchCandidate(ours, ALLOW)).toBe('ours');
  });

  it.each([
    ['not on the allowlist', { serial: 'S9', wwn: 'eui.9' }],
    ['a partition table', { hasChildren: true }],
    ['a mountpoint', { mountpoints: ['/data'] }],
    ['a holder', { holders: ['md0'] }],
    [
      'an md superblock at its end',
      { signatures: [{ type: 'linux_raid_member', label: null }], blkidFoundSignature: true },
    ],
    ['a signature only blkid finds', { blkidFoundSignature: true }],
    [
      'an XFS filesystem with another label',
      { signatures: [{ type: 'xfs', label: 'data' }], blkidFoundSignature: true },
    ],
    ['removable media', { removable: true }],
    ['a SATA name', { name: 'sda' }],
    ['less than the minimum size', { size: MIN_SCRATCH_BYTES - 1 }],
    ['a signature only wipefs finds', { signatures: [{ type: 'linux_raid_member', label: null }] }],
    ['a partition type', { type: 'part' }],
    ['a partition name', { name: 'nvme1n1p1' }],
    ['a name that only ends like an NVMe namespace', { name: 'dm-nvme1n1' }],
    [
      'the scratch label beside a partition table',
      {
        signatures: [
          { type: 'xfs', label: SCRATCH_LABEL },
          { type: 'gpt', label: null },
        ],
        blkidFoundSignature: true,
      },
    ],
    [
      'the scratch label on another filesystem',
      { signatures: [{ type: 'ext4', label: SCRATCH_LABEL }], blkidFoundSignature: true },
    ],
    ['just under 500 GB', { size: 499_999_999_999 }],
  ])('rejects a disk with %s', (_label, overrides) => {
    expect(classifyScratchCandidate(candidate(overrides), ALLOW)).toBe('rejected');
  });
});

describe('chooseScratchDisk', () => {
  it('prefers scratch from an earlier boot over a larger blank disk', () => {
    const ours = candidate({ ...OURS, name: 'nvme2n1', size: MIN_SCRATCH_BYTES });
    const blank = candidate({ name: 'nvme1n1', serial: null, wwn: 'eui.2', size: 7_680_000_000_000 });
    expect(chooseScratchDisk([blank, ours], ALLOW)).toEqual({ disk: ours, verdict: 'ours' });
  });

  it('takes the largest blank disk and breaks ties by serial', () => {
    const allow = [
      { serial: 'B', wwn: null },
      { serial: 'A', wwn: null },
      { serial: 'C', wwn: null },
    ];
    const small = candidate({ name: 'nvme3n1', serial: 'C', size: MIN_SCRATCH_BYTES });
    const b = candidate({ name: 'nvme2n1', serial: 'B' });
    const a = candidate({ name: 'nvme1n1', serial: 'A' });
    expect(chooseScratchDisk([small, b, a], allow)?.disk.serial).toBe('A');
  });

  it('returns null when nothing is eligible', () => {
    expect(chooseScratchDisk([candidate({ hasChildren: true })], ALLOW)).toBeNull();
  });

  it('takes the larger of two disks that are already scratch', () => {
    const small = candidate({ ...OURS, name: 'nvme1n1', serial: 'A', size: MIN_SCRATCH_BYTES });
    const large = candidate({ ...OURS, name: 'nvme2n1', serial: 'B' });
    const allow = allowing(small, large);
    expect(chooseScratchDisk([small, large], allow)).toEqual({ disk: large, verdict: 'ours' });
    expect(chooseScratchDisk([large, small], allow)).toEqual({ disk: large, verdict: 'ours' });
  });

  it('breaks a size tie between scratch disks by the lower serial', () => {
    const low = candidate({ ...OURS, name: 'nvme2n1', serial: 'A' });
    const high = candidate({ ...OURS, name: 'nvme1n1', serial: 'B' });
    const allow = allowing(low, high);
    expect(chooseScratchDisk([high, low], allow)).toEqual({ disk: low, verdict: 'ours' });
    expect(chooseScratchDisk([low, high], allow)).toEqual({ disk: low, verdict: 'ours' });
  });

  it('sorts a disk without a serial after one with a serial at equal size', () => {
    const withSerial = candidate({ name: 'nvme2n1', serial: 'A', wwn: 'eui.2' });
    const without = candidate({ name: 'nvme1n1', serial: null, wwn: 'eui.1' });
    const allow = allowing(withSerial, without);
    expect(chooseScratchDisk([without, withSerial], allow)?.disk).toBe(withSerial);
    expect(chooseScratchDisk([withSerial, without], allow)?.disk).toBe(withSerial);
  });

  it.each([
    [
      'the serial before the wwn and name',
      { name: 'nvme2n1', serial: 'A', wwn: 'eui.2' },
      { name: 'nvme1n1', serial: 'B', wwn: 'eui.1' },
    ],
    ['the serial by code unit, not locale', { serial: 'B' }, { serial: 'a' }],
    ['the wwn', { name: 'nvme2n1', wwn: 'eui.a' }, { name: 'nvme1n1', wwn: 'eui.b' }],
    [
      'the wwn when neither disk has a serial',
      { name: 'nvme2n1', serial: null, wwn: 'eui.a' },
      { name: 'nvme1n1', serial: null, wwn: 'eui.b' },
    ],
    ['a wwn over a missing one', { name: 'nvme2n1', wwn: 'eui.a' }, { name: 'nvme1n1', wwn: null }],
    ['the name', { name: 'nvme1n1' }, { name: 'nvme2n1' }],
  ])('breaks a size tie by %s in either listing order', (_rule, first, second) => {
    const winner = candidate(first);
    const loser = candidate(second);
    const allow = allowing(winner, loser);
    expect(chooseScratchDisk([winner, loser], allow)?.disk).toBe(winner);
    expect(chooseScratchDisk([loser, winner], allow)?.disk).toBe(winner);
  });
});

describe('unambiguousEntries', () => {
  const namespaces = [
    candidate({ name: 'nvme0n1', serial: 'CTRL0', wwn: 'eui.ns1' }),
    candidate({ name: 'nvme0n2', serial: 'CTRL0', wwn: 'eui.ns2' }),
  ];

  it('drops an entry whose serial several namespaces share', () => {
    expect(unambiguousEntries([{ serial: 'CTRL0', wwn: null }], namespaces)).toEqual([]);
  });

  it('keeps an entry whose identifiers together single out one namespace', () => {
    const entry = { serial: 'CTRL0', wwn: 'eui.ns1' };
    expect(unambiguousEntries([entry], namespaces)).toEqual([entry]);
  });

  it('keeps an entry that matches one disk', () => {
    const entry = { serial: 'S1', wwn: null };
    expect(unambiguousEntries([entry], [candidate(), ...namespaces])).toEqual([entry]);
  });

  it('drops an entry that matches no disk', () => {
    expect(unambiguousEntries([{ serial: 'GONE', wwn: null }], namespaces)).toEqual([]);
  });

  it('drops an entry that a non-NVMe disk also matches', () => {
    expect(unambiguousEntries([{ serial: 'S1', wwn: null }], [candidate(), candidate({ name: 'sda' })])).toEqual([]);
  });
});

describe('parseLsblkDisks', () => {
  it('reads removable flags, children and mountpoints', () => {
    const stdout = JSON.stringify({
      blockdevices: [
        {
          name: 'nvme0n1',
          serial: 'S0',
          wwn: 'eui.0',
          size: 960_000_000_000,
          type: 'disk',
          rm: false,
          mountpoints: [null],
          children: [{ name: 'nvme0n1p1' }],
        },
        {
          name: 'nvme1n1',
          serial: 'S1',
          wwn: null,
          size: 3_840_000_000_000,
          type: 'disk',
          rm: '0',
          mountpoints: [null],
        },
      ],
    });
    expect(parseLsblkDisks(stdout)).toEqual([
      {
        name: 'nvme0n1',
        serial: 'S0',
        wwn: 'eui.0',
        size: 960_000_000_000,
        type: 'disk',
        removable: false,
        hasChildren: true,
        mountpoints: [],
      },
      {
        name: 'nvme1n1',
        serial: 'S1',
        wwn: null,
        size: 3_840_000_000_000,
        type: 'disk',
        removable: false,
        hasChildren: false,
        mountpoints: [],
      },
    ]);
  });

  it('trims padded serials and WWNs and reads a blank one as absent', () => {
    const stdout = lsblkOutput(lsblkDevice({ serial: '  S1 ', wwn: '   ' }));
    expect(parseLsblkDisks(stdout)).toMatchObject([{ serial: 'S1', wwn: null }]);
  });

  it('reads removable media and keeps only real mountpoints', () => {
    const stdout = lsblkOutput(lsblkDevice({ rm: true, mountpoints: ['/media/usb', null] }));
    expect(parseLsblkDisks(stdout)).toMatchObject([{ removable: true, mountpoints: ['/media/usb'] }]);
  });

  it('reads an rm of "1" as removable', () => {
    const stdout = lsblkOutput(lsblkDevice({ rm: '1' }));
    expect(parseLsblkDisks(stdout)).toMatchObject([{ removable: true }]);
  });

  it.each([
    ['an unknown string', 'yes'],
    ['a number', 2],
    ['null', null],
    ['missing', undefined],
  ])('throws when rm is %s instead of reading it as fixed', (_kind, rm) => {
    expect(() => parseLsblkDisks(lsblkOutput(lsblkDevice({ rm })))).toThrow();
  });

  it.each([
    ['null', null],
    ['missing', undefined],
  ])('throws when mountpoints is %s instead of reading the disk as unmounted', (_kind, mountpoints) => {
    expect(() => parseLsblkDisks(lsblkOutput(lsblkDevice({ mountpoints })))).toThrow();
  });
});

describe('parseWipefsSignatures', () => {
  it('reads no signatures from empty output', () => {
    expect(parseWipefsSignatures('')).toEqual([]);
  });

  it('reads no signatures from the empty list that Ubuntu prints for a blank disk', () => {
    expect(parseWipefsSignatures('{"signatures": []}')).toEqual([]);
  });

  it('reads the type and label of each signature', () => {
    const stdout = JSON.stringify({
      signatures: [{ device: 'nvme1n1', offset: '0x0', type: 'xfs', uuid: 'u', label: SCRATCH_LABEL }],
    });
    expect(parseWipefsSignatures(stdout)).toEqual([{ type: 'xfs', label: SCRATCH_LABEL }]);
  });
});

function fakeSystem(disks: ScratchCandidate[], overrides: Partial<ScratchSystem> = {}): ScratchSystem {
  const bound = new Set<string>();
  const find = (name: string) => disks.find((disk) => disk.name === name);
  return {
    listDisks: vi.fn(async () =>
      disks.map((disk) => ({
        name: disk.name,
        serial: disk.serial,
        wwn: disk.wwn,
        size: disk.size,
        type: disk.type,
        removable: disk.removable,
        hasChildren: disk.hasChildren,
        mountpoints: disk.mountpoints,
      })),
    ),
    holders: vi.fn(async (name: string) => find(name)?.holders ?? []),
    signatures: vi.fn(async (name: string) => find(name)?.signatures ?? []),
    blkidFoundSignature: vi.fn(async (name: string) => find(name)?.blkidFoundSignature ?? false),
    scratchMountSource: vi.fn(async (): Promise<string | null> => null),
    mkfs: vi.fn(async () => undefined),
    mountScratch: vi.fn(async () => undefined),
    isBound: vi.fn(async (bind: ScratchBind) => bound.has(bind.target)),
    bind: vi.fn(async (bind: ScratchBind) => {
      bound.add(bind.target);
    }),
    stopDocker: vi.fn(async () => undefined),
    unmountDockerTmpfs: vi.fn(async () => undefined),
    startDocker: vi.fn(async () => undefined),
    unmountBind: vi.fn(async () => undefined),
    unmountScratch: vi.fn(async () => undefined),
    restoreDockerTmpfs: vi.fn(async () => undefined),
    ...overrides,
  };
}

function mountedSystem(overrides: Partial<ScratchSystem> = {}): ScratchSystem {
  return fakeSystem([candidate({ ...OURS, mountpoints: ['/scratch'] })], {
    scratchMountSource: vi.fn(async () => 'nvme1n1'),
    isBound: vi.fn(async () => true),
    ...overrides,
  });
}

function callOrder(system: ScratchSystem, ...names: (keyof ScratchSystem)[]): string[] {
  return names
    .flatMap((name) => vi.mocked(system[name]).mock.invocationCallOrder.map((order) => ({ name, order })))
    .sort((a, b) => a.order - b.order)
    .map(({ name }) => name);
}

function callOrders(system: ScratchSystem): number[] {
  return Object.values(system).flatMap((method) => (vi.isMockFunction(method) ? method.mock.invocationCallOrder : []));
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function captureLogs(): BufferedEntry[] {
  const entries: BufferedEntry[] = [];
  setLogSink((entry) => entries.push(entry));
  return entries;
}

afterEach(() => {
  setLogSink(null);
});

function namespaces(first: Partial<ScratchCandidate> = {}): ScratchCandidate[] {
  return [
    candidate({ name: 'nvme0n1', serial: 'CTRL0', wwn: 'eui.ns1', ...first }),
    candidate({ name: 'nvme0n2', serial: 'CTRL0', wwn: 'eui.ns2' }),
  ];
}

const SCRATCH_DISK = { device: 'nvme1n1', serial: 'S1', wwn: 'eui.1', size_bytes: 3_840_000_000_000 };

type Failing = (failure: Error) => Partial<ScratchSystem>;

const FAILING_STEPS: [string, Failing][] = [
  ['mkfs', (failure) => ({ mkfs: vi.fn().mockRejectedValue(failure) })],
  ['mountScratch', (failure) => ({ mountScratch: vi.fn().mockRejectedValue(failure) })],
  ['stopDocker', (failure) => ({ stopDocker: vi.fn().mockRejectedValue(failure) })],
  ['unmountDockerTmpfs', (failure) => ({ unmountDockerTmpfs: vi.fn().mockRejectedValue(failure) })],
  ['bind', (failure) => ({ bind: vi.fn().mockRejectedValue(failure) })],
  ['startDocker', (failure) => ({ startDocker: vi.fn().mockRejectedValue(failure) })],
];

const DOCKER_WINDOW_FAILURES: [string, Failing, string[]][] = [
  ['stopDocker', (failure) => ({ stopDocker: vi.fn().mockRejectedValue(failure) }), ['stopDocker', 'startDocker']],
  [
    'unmountDockerTmpfs',
    (failure) => ({ unmountDockerTmpfs: vi.fn().mockRejectedValue(failure) }),
    ['stopDocker', 'unmountDockerTmpfs', 'startDocker'],
  ],
  [
    'bind',
    (failure) => ({ bind: vi.fn().mockRejectedValue(failure) }),
    ['stopDocker', 'unmountDockerTmpfs', 'bind', 'startDocker'],
  ],
];

const RELEASE_STEPS: (keyof ScratchSystem)[] = [
  'stopDocker',
  'unmountBind',
  'unmountScratch',
  'restoreDockerTmpfs',
  'startDocker',
];

const RELEASE_FAILURES: [string, Failing, string[]][] = [
  ['stopDocker', (failure) => ({ stopDocker: vi.fn().mockRejectedValue(failure) }), ['stopDocker']],
  ['unmountBind', (failure) => ({ unmountBind: vi.fn().mockRejectedValue(failure) }), ['stopDocker', 'unmountBind']],
  [
    'unmountScratch',
    (failure) => ({ unmountScratch: vi.fn().mockRejectedValue(failure) }),
    ['stopDocker', 'unmountBind', 'unmountBind', 'unmountBind', 'unmountScratch'],
  ],
  [
    'restoreDockerTmpfs',
    (failure) => ({ restoreDockerTmpfs: vi.fn().mockRejectedValue(failure) }),
    ['stopDocker', 'unmountBind', 'unmountBind', 'unmountBind', 'unmountScratch', 'restoreDockerTmpfs'],
  ],
];

const FAILING_PROBES: [string, Failing][] = [
  ['holders', (failure) => ({ holders: vi.fn().mockRejectedValue(failure) })],
  ['signatures', (failure) => ({ signatures: vi.fn().mockRejectedValue(failure) })],
  ['blkidFoundSignature', (failure) => ({ blkidFoundSignature: vi.fn().mockRejectedValue(failure) })],
];

describe('SCRATCH_BINDS', () => {
  it('moves docker, containerd and models onto scratch', () => {
    expect(SCRATCH_BINDS).toEqual([
      { subdir: 'docker', target: '/var/lib/docker' },
      { subdir: 'containerd', target: '/var/lib/containerd' },
      { subdir: 'models', target: '/models' },
    ]);
  });
});

describe('registerStorageOperations', () => {
  it('registers storage.prepareScratch', () => {
    clearOperationsForTests();
    registerStorageOperations();
    expect(getHandler('storage.prepareScratch')).toBeDefined();
  });
});

describe('prepareScratch', () => {
  it('formats a blank disk, mounts it and binds Docker and /models onto it', async () => {
    const system = fakeSystem([candidate()]);

    const out = await prepareScratch({ allowlist: ALLOW }, system);

    expect(system.mkfs).toHaveBeenCalledWith('nvme1n1');
    expect(system.mountScratch).toHaveBeenCalledWith('nvme1n1');
    expect(vi.mocked(system.bind).mock.calls.map(([bind]) => bind.target)).toEqual(
      SCRATCH_BINDS.map((bind) => bind.target),
    );
    expect(system.stopDocker).toHaveBeenCalledOnce();
    expect(system.startDocker).toHaveBeenCalledOnce();
    expect(out).toEqual({ ...SCRATCH_DISK, reused: false });
  });

  it('formats and mounts the disk before it stops Docker, binds, and starts Docker again', async () => {
    const system = fakeSystem([candidate()]);

    await prepareScratch({ allowlist: ALLOW }, system);

    expect(
      callOrder(system, 'mkfs', 'mountScratch', 'stopDocker', 'unmountDockerTmpfs', 'bind', 'startDocker'),
    ).toEqual([
      'mkfs',
      'mountScratch',
      'stopDocker',
      'unmountDockerTmpfs',
      ...SCRATCH_BINDS.map(() => 'bind'),
      'startDocker',
    ]);
  });

  it('checks every bind against the disk it is about to use', async () => {
    const system = fakeSystem([candidate()]);

    await prepareScratch({ allowlist: ALLOW }, system);

    expect(vi.mocked(system.isBound).mock.calls.map(([bind, device]) => [bind.target, device])).toEqual(
      SCRATCH_BINDS.map((bind) => [bind.target, 'nvme1n1']),
    );
  });

  it('mounts scratch from an earlier boot without formatting it', async () => {
    const system = fakeSystem([candidate(OURS)]);

    const out = await prepareScratch({ allowlist: ALLOW }, system);

    expect(system.mkfs).not.toHaveBeenCalled();
    expect(system.mountScratch).toHaveBeenCalledWith('nvme1n1');
    expect(out).toEqual({ ...SCRATCH_DISK, reused: true });
  });

  it('names the disk and says to deprovision when scratch from an earlier boot cannot be mounted', async () => {
    const system = fakeSystem([candidate(OURS)], {
      mountScratch: vi.fn().mockRejectedValue(new Error('mount: wrong fs type')),
    });

    await expect(prepareScratch({ allowlist: ALLOW }, system)).rejects.toThrow(
      `${SCRATCH_LABEL} disk nvme1n1 cannot be mounted (mount: wrong fs type); deprovision the device to wipe it again`,
    );

    expect(system.mkfs).not.toHaveBeenCalled();
    expect(system.stopDocker).not.toHaveBeenCalled();
  });

  it('prefers scratch from an earlier boot and never formats a blank disk beside it', async () => {
    const ours = candidate({ ...OURS, name: 'nvme1n1', serial: 'S1', wwn: 'eui.1', size: MIN_SCRATCH_BYTES });
    const blank = candidate({ name: 'nvme2n1', serial: 'S2', wwn: 'eui.2' });
    const system = fakeSystem([blank, ours]);

    const out = await prepareScratch({ allowlist: allowing(ours, blank) }, system);

    expect(system.mkfs).not.toHaveBeenCalled();
    expect(system.mountScratch).toHaveBeenCalledOnce();
    expect(system.mountScratch).toHaveBeenCalledWith('nvme1n1');
    expect(out).toMatchObject({ device: 'nvme1n1', reused: true });
  });

  it('reuses scratch already mounted in this boot without touching Docker', async () => {
    const mounted = candidate({ ...OURS, mountpoints: ['/scratch', '/var/lib/docker'] });
    const system = fakeSystem([mounted], {
      scratchMountSource: vi.fn(async () => 'nvme1n1'),
      isBound: vi.fn(async () => true),
    });

    const out = await prepareScratch({ allowlist: ALLOW }, system);

    expect(system.mkfs).not.toHaveBeenCalled();
    expect(system.mountScratch).not.toHaveBeenCalled();
    expect(system.stopDocker).not.toHaveBeenCalled();
    expect(system.bind).not.toHaveBeenCalled();
    expect(out).toEqual({ ...SCRATCH_DISK, reused: true });
  });

  it('binds only the mounts that are missing from scratch mounted in this boot', async () => {
    const mounted = candidate({ ...OURS, mountpoints: ['/scratch'] });
    const system = fakeSystem([mounted], {
      scratchMountSource: vi.fn(async () => 'nvme1n1'),
      isBound: vi.fn(async (bind: ScratchBind) => bind.subdir !== 'models'),
    });

    await prepareScratch({ allowlist: ALLOW }, system);

    expect(system.mountScratch).not.toHaveBeenCalled();
    expect(vi.mocked(system.bind).mock.calls.map(([bind]) => bind.subdir)).toEqual(['models']);
    expect(vi.mocked(system.isBound).mock.calls.map(([, device]) => device)).toEqual(['nvme1n1', 'nvme1n1', 'nvme1n1']);
    expect(system.stopDocker).toHaveBeenCalledOnce();
    expect(system.startDocker).toHaveBeenCalledOnce();
  });

  it.each([
    ['a disk that is not an allowlisted candidate', [candidate()], 'sdb'],
    [
      'an allowlisted disk that is not scratch',
      [candidate({ signatures: [{ type: 'xfs', label: 'data' }], blkidFoundSignature: true })],
      'nvme1n1',
    ],
    ['a scratch disk the allowlist does not name', [candidate({ ...OURS, serial: 'S9', wwn: 'eui.9' })], 'nvme1n1'],
  ])('refuses to work over a /scratch mount from %s', async (_case, disks, source) => {
    const system = fakeSystem(disks, { scratchMountSource: vi.fn(async () => source) });

    await expect(prepareScratch({ allowlist: ALLOW }, system)).rejects.toThrow(`/scratch is mounted from ${source}`);

    expect(system.mkfs).not.toHaveBeenCalled();
    expect(system.mountScratch).not.toHaveBeenCalled();
    expect(system.stopDocker).not.toHaveBeenCalled();
    expect(system.bind).not.toHaveBeenCalled();
  });

  it('fails without formatting anything when no disk is eligible', async () => {
    const system = fakeSystem([candidate({ hasChildren: true })]);

    await expect(prepareScratch({ allowlist: ALLOW }, system)).rejects.toThrow('no empty disk for scratch');

    expect(system.mkfs).not.toHaveBeenCalled();
    expect(system.mountScratch).not.toHaveBeenCalled();
  });

  it('never probes disks that are not allowlisted NVMe namespaces', async () => {
    const system = fakeSystem([
      candidate({ name: 'sr0', type: 'rom' }),
      candidate({ name: 'nvme5n1', serial: 'S9', wwn: 'eui.9' }),
    ]);

    await expect(prepareScratch({ allowlist: ALLOW }, system)).rejects.toThrow('no empty disk for scratch');

    expect(system.holders).not.toHaveBeenCalled();
    expect(system.signatures).not.toHaveBeenCalled();
    expect(system.blkidFoundSignature).not.toHaveBeenCalled();
  });

  describe('with an allowlist entry that names several disks', () => {
    it('refuses a serial that several namespaces share', async () => {
      const system = fakeSystem(namespaces());

      await expect(prepareScratch({ allowlist: [{ serial: 'CTRL0', wwn: null }] }, system)).rejects.toThrow(
        'no empty disk for scratch',
      );

      expect(system.signatures).not.toHaveBeenCalled();
      expect(system.mkfs).not.toHaveBeenCalled();
    });

    it.each([
      ['nvme0n1', 'eui.ns1'],
      ['nvme0n2', 'eui.ns2'],
    ])('uses only %s when an entry singles it out by serial and wwn', async (name, wwn) => {
      const system = fakeSystem(namespaces());

      const out = await prepareScratch({ allowlist: [{ serial: 'CTRL0', wwn }] }, system);

      expect(out.device).toBe(name);
      expect(system.signatures).toHaveBeenCalledTimes(1);
      expect(system.signatures).toHaveBeenCalledWith(name);
      expect(system.mkfs).toHaveBeenCalledOnce();
      expect(system.mkfs).toHaveBeenCalledWith(name);
    });

    it('refuses a serial that a SATA disk also carries', async () => {
      const system = fakeSystem([candidate(), candidate({ name: 'sda', wwn: 'naa.1' })]);

      await expect(prepareScratch({ allowlist: [{ serial: 'S1', wwn: null }] }, system)).rejects.toThrow(
        'no empty disk for scratch',
      );

      expect(system.signatures).not.toHaveBeenCalled();
      expect(system.mkfs).not.toHaveBeenCalled();
    });

    it('refuses to reuse a /scratch mount from a disk that its entry shares with another', async () => {
      const system = fakeSystem(namespaces(OURS), { scratchMountSource: vi.fn(async () => 'nvme0n1') });

      await expect(prepareScratch({ allowlist: [{ serial: 'CTRL0', wwn: null }] }, system)).rejects.toThrow(
        '/scratch is mounted from nvme0n1',
      );

      expect(system.mkfs).not.toHaveBeenCalled();
      expect(system.stopDocker).not.toHaveBeenCalled();
      expect(system.bind).not.toHaveBeenCalled();
    });
  });

  describe('formatting', () => {
    it('formats only the larger of two blank disks, after probing both', async () => {
      const small = candidate({ name: 'nvme1n1', serial: 'S1', wwn: 'eui.1', size: MIN_SCRATCH_BYTES });
      const large = candidate({ name: 'nvme2n1', serial: 'S2', wwn: 'eui.2' });
      const system = fakeSystem([small, large]);

      await prepareScratch({ allowlist: allowing(small, large) }, system);

      expect(system.mkfs).toHaveBeenCalledOnce();
      expect(system.mkfs).toHaveBeenCalledWith('nvme2n1');
      const order = callOrder(system, 'holders', 'signatures', 'blkidFoundSignature', 'mkfs');
      expect(order).toHaveLength(7);
      expect(order.indexOf('mkfs')).toBe(6);
    });

    it.each(FAILING_PROBES)('never formats when %s fails', async (_probe, failing) => {
      const failure = new Error('probe failed');
      const system = fakeSystem([candidate()], failing(failure));

      await expect(prepareScratch({ allowlist: ALLOW }, system)).rejects.toBe(failure);

      expect(system.mkfs).not.toHaveBeenCalled();
    });
  });

  describe('when a step fails', () => {
    it.each(FAILING_STEPS)('rejects with the error that %s throws', async (_step, failing) => {
      const failure = new Error('step failed');
      const system = fakeSystem([candidate()], failing(failure));

      await expect(prepareScratch({ allowlist: ALLOW }, system)).rejects.toBe(failure);
    });

    it.each(DOCKER_WINDOW_FAILURES)(
      'runs no further step of the Docker window and starts Docker again when %s fails',
      async (_step, failing, sequence) => {
        const system = fakeSystem([candidate()], failing(new Error('step failed')));

        await expect(prepareScratch({ allowlist: ALLOW }, system)).rejects.toThrow('step failed');

        expect(callOrder(system, 'stopDocker', 'unmountDockerTmpfs', 'bind', 'startDocker')).toEqual(sequence);
      },
    );

    it('rethrows the bind error and logs the failed restart when starting Docker again also fails', async () => {
      const entries = captureLogs();
      const failure = new Error('bind failed');
      const system = fakeSystem([candidate()], {
        bind: vi.fn().mockRejectedValue(failure),
        startDocker: vi.fn().mockRejectedValue(new Error('start failed')),
      });

      await expect(prepareScratch({ allowlist: ALLOW }, system)).rejects.toBe(failure);

      expect(system.startDocker).toHaveBeenCalledOnce();
      expect(entries).toContainEqual(
        expect.objectContaining({ log_level: 'error', message: expect.stringContaining('start failed') }),
      );
    });

    it('leaves Docker and the mounts alone when the disk cannot be formatted', async () => {
      const system = fakeSystem([candidate()], { mkfs: vi.fn().mockRejectedValue(new Error('mkfs failed')) });

      await expect(prepareScratch({ allowlist: ALLOW }, system)).rejects.toThrow('mkfs failed');

      expect(system.mountScratch).not.toHaveBeenCalled();
      expect(system.stopDocker).not.toHaveBeenCalled();
      expect(system.bind).not.toHaveBeenCalled();
    });
  });

  describe('when calls overlap', () => {
    it('runs them one at a time', async () => {
      const gate = deferred();
      const first = fakeSystem([candidate()], {
        holders: vi.fn(async () => {
          await gate.promise;
          return [];
        }),
      });
      const second = fakeSystem([candidate()]);

      const both = Promise.all([
        prepareScratch({ allowlist: ALLOW }, first),
        prepareScratch({ allowlist: ALLOW }, second),
      ]);
      try {
        await vi.waitFor(() => expect(first.holders).toHaveBeenCalled());
        expect(second.listDisks).not.toHaveBeenCalled();
      } finally {
        gate.resolve();
      }
      await both;

      expect(Math.min(...callOrders(second))).toBeGreaterThan(Math.max(...callOrders(first)));
    });

    it('stops a queued call that is aborted while it waits', async () => {
      const gate = deferred();
      const running = fakeSystem([candidate()], {
        holders: vi.fn(async () => {
          await gate.promise;
          return [];
        }),
      });
      const queued = fakeSystem([candidate()]);
      const controller = new AbortController();

      const runningCall = prepareScratch({ allowlist: ALLOW }, running);
      const queuedCall = prepareScratch({ allowlist: ALLOW }, queued, controller.signal);
      const queuedRejection = expect(queuedCall).rejects.toThrow('aborted before probing the disks');
      try {
        await vi.waitFor(() => expect(running.holders).toHaveBeenCalled());
        controller.abort();
      } finally {
        gate.resolve();
      }
      await runningCall;
      await queuedRejection;

      expect(queued.listDisks).not.toHaveBeenCalled();
    });

    it('runs the next call after one that failed', async () => {
      const failing = fakeSystem([candidate()], { listDisks: vi.fn().mockRejectedValue(new Error('lsblk failed')) });
      const next = fakeSystem([candidate()]);

      await expect(prepareScratch({ allowlist: ALLOW }, failing)).rejects.toThrow('lsblk failed');

      await expect(prepareScratch({ allowlist: ALLOW }, next)).resolves.toMatchObject({ device: 'nvme1n1' });
    });
  });

  describe('when the dispatch is aborted', () => {
    it('stops before probing when it is already aborted', async () => {
      const controller = new AbortController();
      controller.abort();
      const system = fakeSystem([candidate()]);

      await expect(prepareScratch({ allowlist: ALLOW }, system, controller.signal)).rejects.toThrow(
        'aborted before probing the disks',
      );

      expect(system.listDisks).not.toHaveBeenCalled();
    });

    it('stops before mkfs when it aborts while probing', async () => {
      const controller = new AbortController();
      const system = fakeSystem([candidate()], {
        blkidFoundSignature: vi.fn(async () => {
          controller.abort();
          return false;
        }),
      });

      await expect(prepareScratch({ allowlist: ALLOW }, system, controller.signal)).rejects.toThrow(
        'aborted before mkfs',
      );

      expect(system.mkfs).not.toHaveBeenCalled();
      expect(system.mountScratch).not.toHaveBeenCalled();
    });

    it('stops before the Docker window when it aborts while formatting', async () => {
      const controller = new AbortController();
      const system = fakeSystem([candidate()], {
        mkfs: vi.fn(async () => {
          controller.abort();
        }),
      });

      await expect(prepareScratch({ allowlist: ALLOW }, system, controller.signal)).rejects.toThrow(
        'aborted before stopping docker',
      );

      expect(system.mountScratch).toHaveBeenCalledWith('nvme1n1');
      expect(system.stopDocker).not.toHaveBeenCalled();
    });

    it('stops before the Docker window when it aborts after finding scratch mounted', async () => {
      const controller = new AbortController();
      const system = fakeSystem([candidate({ ...OURS, mountpoints: ['/scratch'] })], {
        scratchMountSource: vi.fn(async () => {
          controller.abort();
          return 'nvme1n1';
        }),
      });

      await expect(prepareScratch({ allowlist: ALLOW }, system, controller.signal)).rejects.toThrow(
        'aborted before stopping docker',
      );

      expect(system.stopDocker).not.toHaveBeenCalled();
    });

    it('finishes the Docker window when it aborts inside it', async () => {
      const controller = new AbortController();
      const system = fakeSystem([candidate()], {
        stopDocker: vi.fn(async () => {
          controller.abort();
        }),
      });

      const out = await prepareScratch({ allowlist: ALLOW }, system, controller.signal);

      expect(vi.mocked(system.bind).mock.calls.map(([bind]) => bind.target)).toEqual(
        SCRATCH_BINDS.map((bind) => bind.target),
      );
      expect(system.startDocker).toHaveBeenCalledOnce();
      expect(out).toEqual({ ...SCRATCH_DISK, reused: false });
    });

    it('still starts Docker again when it aborts inside the window and a bind fails', async () => {
      const controller = new AbortController();
      const failure = new Error('bind failed');
      const system = fakeSystem([candidate()], {
        stopDocker: vi.fn(async () => {
          controller.abort();
        }),
        bind: vi.fn().mockRejectedValue(failure),
      });

      await expect(prepareScratch({ allowlist: ALLOW }, system, controller.signal)).rejects.toBe(failure);

      expect(system.startDocker).toHaveBeenCalledOnce();
    });
  });
});

describe('releaseScratch', () => {
  it('does nothing when /scratch is not mounted', async () => {
    const system = fakeSystem([candidate()]);

    await releaseScratch(system);

    expect(system.scratchMountSource).toHaveBeenCalledOnce();
    expect(callOrder(system, 'isBound', ...RELEASE_STEPS)).toEqual([]);
  });

  it('stops Docker, unmounts every bind and /scratch, restores the tmpfs and starts Docker, in that order', async () => {
    const system = mountedSystem();

    await releaseScratch(system);

    expect(callOrder(system, ...RELEASE_STEPS)).toEqual([
      'stopDocker',
      'unmountBind',
      'unmountBind',
      'unmountBind',
      'unmountScratch',
      'restoreDockerTmpfs',
      'startDocker',
    ]);
    expect(vi.mocked(system.unmountBind).mock.calls.map(([bind]) => bind.target)).toEqual([
      '/models',
      '/var/lib/containerd',
      '/var/lib/docker',
    ]);
  });

  it('asks about the binds in reverse order, against the disk /scratch is mounted from', async () => {
    const system = mountedSystem();

    await releaseScratch(system);

    expect(vi.mocked(system.isBound).mock.calls.map(([bind, device]) => [bind.target, device])).toEqual([
      ['/models', 'nvme1n1'],
      ['/var/lib/containerd', 'nvme1n1'],
      ['/var/lib/docker', 'nvme1n1'],
    ]);
  });

  it('probes the binds before it stops Docker', async () => {
    const system = mountedSystem();

    await releaseScratch(system);

    expect(callOrder(system, 'isBound', 'stopDocker')).toEqual(['isBound', 'isBound', 'isBound', 'stopDocker']);
  });

  it('unmounts only the binds that come from the scratch disk', async () => {
    const system = mountedSystem({ isBound: vi.fn(async (bind: ScratchBind) => bind.subdir === 'containerd') });

    await releaseScratch(system);

    expect(vi.mocked(system.unmountBind).mock.calls.map(([bind]) => bind.target)).toEqual(['/var/lib/containerd']);
    expect(callOrder(system, ...RELEASE_STEPS)).toEqual([
      'stopDocker',
      'unmountBind',
      'unmountScratch',
      'restoreDockerTmpfs',
      'startDocker',
    ]);
  });

  it('still releases /scratch when none of the binds are in place', async () => {
    const system = mountedSystem({ isBound: vi.fn(async () => false) });

    await releaseScratch(system);

    expect(callOrder(system, ...RELEASE_STEPS)).toEqual([
      'stopDocker',
      'unmountScratch',
      'restoreDockerTmpfs',
      'startDocker',
    ]);
  });

  it.each(RELEASE_FAILURES)(
    'throws, runs no further step and does not start Docker when %s fails',
    async (_step, failing, sequence) => {
      const failure = new Error('step failed');
      const system = mountedSystem(failing(failure));

      await expect(releaseScratch(system)).rejects.toMatchObject({
        message: 'could not release the scratch disk: step failed',
        cause: failure,
      });

      expect(callOrder(system, ...RELEASE_STEPS)).toEqual(sequence);
    },
  );

  it('logs a Docker that does not start again and still returns once the disk is released', async () => {
    const entries = captureLogs();
    const system = mountedSystem({ startDocker: vi.fn().mockRejectedValue(new Error('start failed')) });

    await expect(releaseScratch(system)).resolves.toBeUndefined();

    expect(callOrder(system, ...RELEASE_STEPS)).toEqual([
      'stopDocker',
      'unmountBind',
      'unmountBind',
      'unmountBind',
      'unmountScratch',
      'restoreDockerTmpfs',
      'startDocker',
    ]);
    expect(entries).toContainEqual(
      expect.objectContaining({ log_level: 'error', message: expect.stringContaining('start failed') }),
    );
  });

  it('fails without touching Docker when it cannot tell whether /scratch is mounted', async () => {
    const failure = new Error('findmnt failed');
    const system = fakeSystem([candidate()], { scratchMountSource: vi.fn().mockRejectedValue(failure) });

    await expect(releaseScratch(system)).rejects.toBe(failure);

    expect(callOrder(system, ...RELEASE_STEPS)).toEqual([]);
  });

  it('stops before the Docker window when the dispatch aborts while it probes', async () => {
    const controller = new AbortController();
    const system = mountedSystem({
      isBound: vi.fn(async () => {
        controller.abort();
        return true;
      }),
    });

    await expect(releaseScratch(system, controller.signal)).rejects.toThrow('aborted before stopping docker');

    expect(callOrder(system, ...RELEASE_STEPS)).toEqual([]);
  });

  it('finishes the release when the dispatch aborts inside the Docker window', async () => {
    const controller = new AbortController();
    const system = mountedSystem({
      stopDocker: vi.fn(async () => {
        controller.abort();
      }),
    });

    await releaseScratch(system, controller.signal);

    expect(system.unmountScratch).toHaveBeenCalledOnce();
    expect(system.startDocker).toHaveBeenCalledOnce();
  });

  describe('next to prepareScratch', () => {
    it('waits for a preparation that is running', async () => {
      const gate = deferred();
      const preparing = fakeSystem([candidate()], {
        holders: vi.fn(async () => {
          await gate.promise;
          return [];
        }),
      });
      const releasing = mountedSystem();

      const both = Promise.all([prepareScratch({ allowlist: ALLOW }, preparing), releaseScratch(releasing)]);
      try {
        await vi.waitFor(() => expect(preparing.holders).toHaveBeenCalled());
        expect(releasing.scratchMountSource).not.toHaveBeenCalled();
      } finally {
        gate.resolve();
      }
      await both;

      expect(Math.min(...callOrders(releasing))).toBeGreaterThan(Math.max(...callOrders(preparing)));
    });

    it('makes a preparation wait for a release that is running', async () => {
      const gate = deferred();
      const releasing = mountedSystem({
        scratchMountSource: vi.fn(async () => {
          await gate.promise;
          return 'nvme1n1';
        }),
      });
      const preparing = fakeSystem([candidate()]);

      const both = Promise.all([releaseScratch(releasing), prepareScratch({ allowlist: ALLOW }, preparing)]);
      try {
        await vi.waitFor(() => expect(releasing.scratchMountSource).toHaveBeenCalled());
        expect(preparing.listDisks).not.toHaveBeenCalled();
      } finally {
        gate.resolve();
      }
      await both;

      expect(Math.min(...callOrders(preparing))).toBeGreaterThan(Math.max(...callOrders(releasing)));
    });

    it('runs the next call after a release that failed', async () => {
      const failing = mountedSystem({ unmountScratch: vi.fn().mockRejectedValue(new Error('busy')) });
      const next = fakeSystem([candidate()]);

      await expect(releaseScratch(failing)).rejects.toThrow('could not release the scratch disk: busy');

      await expect(prepareScratch({ allowlist: ALLOW }, next)).resolves.toMatchObject({ device: 'nvme1n1' });
    });
  });
});
