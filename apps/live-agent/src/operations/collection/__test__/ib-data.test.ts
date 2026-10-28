import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:fs/promises', async () => {
  const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  return { ...actual, access: vi.fn(), readdir: vi.fn(), readFile: vi.fn() };
});

import { access, readdir, readFile } from 'node:fs/promises';
import { clearOperationsForTests, getHandler } from '../../../dispatch/registry';
import { portGuidFromGid, registerIbDataCollector } from '../ib-data';

const accessMock = vi.mocked(access);
const readdirMock = vi.mocked(readdir);
const readFileMock = vi.mocked(readFile);
const ctx = {} as never;

function sysfs(files: Record<string, string>): void {
  readFileMock.mockImplementation(async (path) => {
    const value = files[String(path)];
    if (value === undefined) throw Object.assign(new Error(`EACCES ${String(path)}`), { code: 'EACCES' });
    return `${value}\n`;
  });
}

const port = (dev: string, extra: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(extra).map(([file, value]) => [`/sys/class/infiniband/${dev}/${file}`, value]));

describe('portGuidFromGid', () => {
  it('takes the low 64 bits of the default GID as the port GUID', () => {
    expect(portGuidFromGid('fe80:0000:0000:0000:a088:c203:00e1:0101')).toBe('a088:c203:00e1:0101');
    expect(portGuidFromGid('FE80:0000:0000:0000:A088:C203:00E1:0101\n')).toBe('a088:c203:00e1:0101');
  });

  it.each([null, '', 'a088:c203:00e1:0101', 'fe80::a088:c203:00e1:0101', 'fe80:0000:0000:0000:0000:0000:0000:0000'])(
    'returns null for %j',
    (gid) => {
      expect(portGuidFromGid(gid)).toBeNull();
    },
  );
});

describe('collection.ib_data', () => {
  beforeEach(() => {
    clearOperationsForTests();
    vi.clearAllMocks();
    accessMock.mockResolvedValue(undefined);
    readdirMock.mockResolvedValue(['mlx5_0', 'mlx5_1', 'eth0'] as never);
    registerIbDataCollector();
  });

  it('reports the port GUID from the default GID and the node GUID beside it', async () => {
    sysfs({
      ...port('mlx5_0', {
        node_guid: 'a088:c203:00e1:0101',
        'ports/1/gids/0': 'fe80:0000:0000:0000:a088:c203:00e1:0101',
        'ports/1/rate': '400 Gb/sec (4X NDR)',
        'ports/1/link_layer': 'InfiniBand',
        'ports/1/state': '4: ACTIVE',
        'ports/1/phys_state': '5: LinkUp',
        'device/device': '0x1021',
      }),
      ...port('mlx5_1', {
        node_guid: 'a088:c203:00e1:0102',
        'ports/1/gids/0': 'fe80:0000:0000:0000:a288:c2ff:fee1:0102',
        'ports/1/link_layer': 'Ethernet',
      }),
    });
    const registration = getHandler('collection.ib_data');
    if (registration === undefined) throw new Error('collector not registered');

    const output = registration.output.parse(await registration.handler({}, ctx));

    expect(output).toMatchObject({
      ib_data: [
        { mlx5_name: 'mlx5_0', guid: 'a088:c203:00e1:0101', node_guid: 'a088:c203:00e1:0101', link_type: 'InfiniBand' },
        { mlx5_name: 'mlx5_1', guid: 'a288:c2ff:fee1:0102', node_guid: 'a088:c203:00e1:0102', link_type: 'Ethernet' },
      ],
    });
  });

  it('falls back to the node GUID when the default GID is unreadable, and to null when both are', async () => {
    sysfs({
      ...port('mlx5_0', { node_guid: 'a088:c203:00e1:0101', 'ports/1/link_layer': 'InfiniBand' }),
      ...port('mlx5_1', { 'ports/1/link_layer': 'InfiniBand' }),
    });
    const registration = getHandler('collection.ib_data');
    if (registration === undefined) throw new Error('collector not registered');

    const output = registration.output.parse(await registration.handler({}, ctx));

    expect(output).toMatchObject({
      ib_data: [
        { mlx5_name: 'mlx5_0', guid: 'a088:c203:00e1:0101', node_guid: 'a088:c203:00e1:0101' },
        { mlx5_name: 'mlx5_1', guid: null, node_guid: null },
      ],
    });
  });
});
