import { GpuVendor } from '@repo/database';
import { formatMacAddress } from '@repo/database/extensions/mac-address';
import type { LoggerService } from 'src/logger/logger.service';
import type { PrismaClient } from 'src/prisma/prisma.client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMutations } from '../apply-mutations';
import type { DeviceMutation } from '../collectors/collector.types';
import { interfaceNameResolver } from '../collectors/interface-name';
import { mergeMutations } from '../merge-mutations';

const silentLogger = {
  log: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
  verbose: vi.fn(),
} as unknown as LoggerService;

const DEVICE_ID = 'device-uuid-1';

interface IfaceRow {
  id: string;
  name: string;
  macAddress: string | null;
}

interface IfaceWhere {
  name?: string;
  macAddress?: { equals: string };
  id?: { not: string };
}

interface IpRow {
  id: string;
  address: string;
  interfaceId: string | null;
}

const host = (address: string) => address.split('/')[0];

const makeHarness = ({
  drivesRemoved = 0,
  gpusRemoved = 0,
  edgesRemoved = 0,
  interfaces = [],
  ipAddresses = [],
  zone = null,
}: {
  drivesRemoved?: number;
  gpusRemoved?: number;
  edgesRemoved?: number;
  interfaces?: IfaceRow[];
  ipAddresses?: IpRow[];
  zone?: { organizationId: string; networkType: string } | null;
} = {}) => {
  const storageDriveUpsert = vi.fn();
  const storageDriveDeleteMany = vi.fn().mockResolvedValue({ count: drivesRemoved });
  const gpuUpsert = vi.fn();
  const gpuDeleteMany = vi.fn().mockResolvedValue({ count: gpusRemoved });
  const nvlinkDeleteMany = vi.fn().mockResolvedValue({ count: edgesRemoved });

  const ifaceRows = interfaces.map((row) => ({ ...row }));
  let ifaceSeq = 0;
  const storedMac = (mac: string | null | undefined) => (typeof mac === 'string' ? formatMacAddress(mac) : null);
  const interfaceFindFirst = vi.fn(async ({ where }: { where: IfaceWhere }) => {
    const row = ifaceRows.find(
      (r) =>
        (where.name === undefined || r.name === where.name) &&
        (where.macAddress === undefined || r.macAddress?.toLowerCase() === where.macAddress.equals.toLowerCase()) &&
        (where.id === undefined || r.id !== where.id.not),
    );
    return row ? { id: row.id, name: row.name } : null;
  });
  const interfaceUpdate = vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<IfaceRow> }) => {
    const row = ifaceRows.find((r) => r.id === where.id);
    if (row && data.name !== undefined) row.name = data.name;
    if (row && data.macAddress !== undefined) row.macAddress = storedMac(data.macAddress);
    return { id: where.id };
  });
  const interfaceCreate = vi.fn(async ({ data }: { data: { name: string; macAddress?: string | null } }) => {
    const row = { id: `iface-${++ifaceSeq}`, name: data.name, macAddress: storedMac(data.macAddress) };
    ifaceRows.push(row);
    return { id: row.id };
  });

  const ipRows = ipAddresses.map((row) => ({ ...row }));
  let ipSeq = ipAddresses.length;
  const queryRaw = vi.fn(async ({ values }: { values: unknown[] }) => {
    const address = values.find((v) => typeof v === 'string' && /[.:]/.test(v));
    if (typeof address !== 'string') return [];
    const row = ipRows.find((r) => host(r.address) === host(address));
    return row ? [{ id: row.id, interfaceId: row.interfaceId, deviceId: row.interfaceId ? DEVICE_ID : null }] : [];
  });
  const ipAddressCreate = vi.fn(async ({ data }: { data: { address: string; interfaceId: string } }) => {
    ipRows.push({ id: `ip-${++ipSeq}`, address: data.address, interfaceId: data.interfaceId });
    return {};
  });
  const ipAddressUpdate = vi.fn(async ({ where, data }: { where: { id: string }; data: { interfaceId: string } }) => {
    const row = ipRows.find((r) => r.id === where.id);
    if (row) row.interfaceId = data.interfaceId;
    return {};
  });

  const tx = {
    $queryRaw: queryRaw,
    device: {
      update: vi.fn(),
      findUnique: vi.fn().mockResolvedValue({ supplierId: 'org-1', zoneId: 'zone-1', zone }),
    },
    cpu: { upsert: vi.fn() },
    gpu: { upsert: gpuUpsert, deleteMany: gpuDeleteMany },
    nvlinkEdge: { upsert: vi.fn(), deleteMany: nvlinkDeleteMany },
    storageDrive: { upsert: storageDriveUpsert, deleteMany: storageDriveDeleteMany },
    memoryConfig: { upsert: vi.fn() },
    interface: { findFirst: interfaceFindFirst, update: interfaceUpdate, create: interfaceCreate },
    ipAddress: { create: ipAddressCreate, update: ipAddressUpdate },
  };

  const prisma = {
    $transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
  } as unknown as PrismaClient;

  return {
    prisma,
    storageDriveUpsert,
    storageDriveDeleteMany,
    gpuUpsert,
    gpuDeleteMany,
    nvlinkDeleteMany,
    interfaceCreate,
    interfaceUpdate,
    ifaceRows,
    ipRows,
    queryRaw,
    driveRemoveArgs: () => storageDriveDeleteMany.mock.calls.map((call) => (call[0] as { where: unknown }).where),
    gpuRemoveArgs: () => gpuDeleteMany.mock.calls.map((call) => (call[0] as { where: unknown }).where),
  };
};

describe('applyMutations — StorageDrive reconciliation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('deletes rows this run did not report, so a pulled disk cannot linger', async () => {
    const harness = makeHarness({ drivesRemoved: 1 });

    const result = await applyMutations(
      harness.prisma,
      DEVICE_ID,
      { upserts: { storageDrives: [{ name: 'nvme0n1', type: 'NVME', sizeBytes: 3_840_000_000_000n }] } },
      silentLogger,
    );

    expect(harness.driveRemoveArgs()).toEqual([{ deviceId: DEVICE_ID, name: { notIn: ['nvme0n1'] } }]);
    expect(result.upsertCounts['storageDrives:removed']).toBe(1);
  });

  it('spares every reported drive when two collectors both report the same disk', async () => {
    const harness = makeHarness();

    await applyMutations(
      harness.prisma,
      DEVICE_ID,
      {
        upserts: {
          storageDrives: [
            { name: 'nvme0n1', type: 'NVME', sizeBytes: 1n },
            { name: 'nvme0n1', type: 'NVME', sizeBytes: 1n, busPath: 'pci-0000:04:00.0' },
            { name: 'sda', type: 'SSD', sizeBytes: 2n },
          ],
        },
      },
      silentLogger,
    );

    expect(harness.driveRemoveArgs()).toEqual([
      { deviceId: DEVICE_ID, name: { notIn: ['nvme0n1', 'nvme0n1', 'sda'] } },
    ]);
  });

  it('does not delete when no storage collector reported, so a dropped collector cannot wipe inventory', async () => {
    const harness = makeHarness();

    await applyMutations(harness.prisma, DEVICE_ID, { upserts: { storageDrives: [] } }, silentLogger);

    expect(harness.storageDriveUpsert).not.toHaveBeenCalled();
    expect(harness.storageDriveDeleteMany).not.toHaveBeenCalled();
  });

  it('omits the removed count when nothing was stale', async () => {
    const harness = makeHarness({ drivesRemoved: 0 });

    const result = await applyMutations(
      harness.prisma,
      DEVICE_ID,
      { upserts: { storageDrives: [{ name: 'nvme0n1', type: 'NVME', sizeBytes: 1n }] } },
      silentLogger,
    );

    expect(harness.storageDriveDeleteMany).toHaveBeenCalledTimes(1);
    expect(result.upsertCounts['storageDrives:removed']).toBeUndefined();
  });
});

describe('applyMutations — Gpu reconciliation', () => {
  const gpu = (index: number) => ({ index, model: 'NVIDIA H100', vendor: GpuVendor.NVIDIA });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('deletes indices this run did not report, since the upsert alone never lowers the gpu count', async () => {
    const harness = makeHarness({ gpusRemoved: 2 });

    const result = await applyMutations(
      harness.prisma,
      DEVICE_ID,
      { upserts: { gpus: [gpu(0), gpu(1)] } },
      silentLogger,
    );

    expect(harness.gpuRemoveArgs()).toEqual([{ deviceId: DEVICE_ID, index: { notIn: [0, 1] } }]);
    expect(result.upsertCounts['gpus:removed']).toBe(2);
  });

  it('does not delete when an empty nvidia collector reported no GPUs', async () => {
    const harness = makeHarness();

    await applyMutations(harness.prisma, DEVICE_ID, { upserts: { gpus: [] } }, silentLogger);

    expect(harness.gpuUpsert).not.toHaveBeenCalled();
    expect(harness.gpuDeleteMany).not.toHaveBeenCalled();
  });

  it('omits the removed count when nothing was stale', async () => {
    const harness = makeHarness({ gpusRemoved: 0 });

    const result = await applyMutations(harness.prisma, DEVICE_ID, { upserts: { gpus: [gpu(0)] } }, silentLogger);

    expect(harness.gpuDeleteMany).toHaveBeenCalledTimes(1);
    expect(result.upsertCounts['gpus:removed']).toBeUndefined();
  });

  it('sweeps nvlink edges pointing at a swept card, since NvlinkEdge holds no Gpu fk to cascade', async () => {
    const harness = makeHarness({ gpusRemoved: 1, edgesRemoved: 3 });

    const result = await applyMutations(
      harness.prisma,
      DEVICE_ID,
      { upserts: { gpus: [gpu(0), gpu(1)] } },
      silentLogger,
    );

    expect(harness.nvlinkDeleteMany).toHaveBeenCalledWith({
      where: {
        deviceId: DEVICE_ID,
        OR: [{ sourceGpuIndex: { notIn: [0, 1] } }, { targetGpuIndex: { notIn: [0, 1] } }],
      },
    });
    expect(result.upsertCounts['nvlinkEdges:removed']).toBe(3);
  });

  it('does not sweep edges when an empty nvidia report swept no cards', async () => {
    const harness = makeHarness();

    await applyMutations(harness.prisma, DEVICE_ID, { upserts: { gpus: [] } }, silentLogger);

    expect(harness.nvlinkDeleteMany).not.toHaveBeenCalled();
  });
});

describe('applyMutations — Interface reconciliation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('updates a renamed live row carrying the same MAC in place, under the live name', async () => {
    const harness = makeHarness({ interfaces: [{ id: 'if-1', name: 'eth0', macAddress: 'aa:bb:cc:dd:ee:01' }] });

    await applyMutations(
      harness.prisma,
      DEVICE_ID,
      { upserts: { interfaces: [{ name: 'eno1', macAddress: 'AA-BB-CC-DD-EE-01' }] } },
      silentLogger,
    );

    expect(harness.interfaceCreate).not.toHaveBeenCalled();
    expect(harness.interfaceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'if-1' }, data: expect.objectContaining({ name: 'eno1' }) }),
    );
    expect(harness.ifaceRows.map((row) => row.name)).toEqual(['eno1']);
    expect(silentLogger.warn).not.toHaveBeenCalled();
  });

  it('keeps the seeded name on a VPC row matched by MAC, confirming it rather than adopting the live name', async () => {
    const harness = makeHarness({
      interfaces: [{ id: 'if-1', name: 'eth0', macAddress: 'aa:bb:cc:dd:ee:01' }],
      zone: { organizationId: 'org-1', networkType: 'VPC' },
    });

    await applyMutations(
      harness.prisma,
      DEVICE_ID,
      { upserts: { interfaces: [{ name: 'eno1', macAddress: 'AA-BB-CC-DD-EE-01' }] } },
      silentLogger,
    );

    expect(harness.interfaceCreate).not.toHaveBeenCalled();
    expect(harness.interfaceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'if-1' }, data: expect.objectContaining({ name: 'eth0' }) }),
    );
    expect(harness.ifaceRows.map((row) => row.name)).toEqual(['eth0']);
  });

  it('stores a second interface reporting an already-written MAC without one and reports the clash', async () => {
    const harness = makeHarness();

    const result = await applyMutations(
      harness.prisma,
      DEVICE_ID,
      {
        upserts: {
          interfaces: [
            { name: 'bond0', macAddress: 'aa:bb:cc:dd:ee:01' },
            { name: 'eth0', macAddress: 'aa:bb:cc:dd:ee:01' },
          ],
        },
      },
      silentLogger,
    );

    expect(harness.interfaceUpdate).not.toHaveBeenCalled();
    expect(harness.ifaceRows).toEqual([
      { id: 'iface-1', name: 'bond0', macAddress: 'aa:bb:cc:dd:ee:01' },
      { id: 'iface-2', name: 'eth0', macAddress: null },
    ]);
    expect(result.interfaceMacClashes).toEqual([{ owner: 'bond0', twin: 'eth0', macAddress: 'aa:bb:cc:dd:ee:01' }]);
    expect(silentLogger.warn).not.toHaveBeenCalled();
  });

  it('leaves the MAC on the live row that already holds it when a name-matched interface reports it', async () => {
    const harness = makeHarness({
      interfaces: [
        { id: 'if-1', name: 'eth0', macAddress: 'aa:bb:cc:dd:ee:01' },
        { id: 'if-2', name: 'eth1', macAddress: 'aa:bb:cc:dd:ee:02' },
      ],
    });

    const result = await applyMutations(
      harness.prisma,
      DEVICE_ID,
      { upserts: { interfaces: [{ name: 'eth1', macAddress: 'aa:bb:cc:dd:ee:01' }] } },
      silentLogger,
    );

    expect(harness.interfaceCreate).not.toHaveBeenCalled();
    expect(harness.interfaceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'if-2' },
        data: expect.objectContaining({ name: 'eth1', macAddress: null }),
      }),
    );
    expect(harness.ifaceRows.find((row) => row.id === 'if-1')?.macAddress).toBe('aa:bb:cc:dd:ee:01');
    expect(result.interfaceMacClashes).toEqual([{ owner: 'eth0', twin: 'eth1', macAddress: 'aa:bb:cc:dd:ee:01' }]);
  });
});

describe('applyMutations — one row per NIC', () => {
  const MAC = '52:54:00:da:00:05';
  const ADDRESS = '192.168.200.100/24';
  const ADDRESS_V6 = '2001:db8::5/64';
  // an older zone controller renamed the boot nic to the eth0 placeholder
  const resolve = interfaceNameResolver([{ ifname: 'eth0', altnames: ['enp0s2'] }]);
  // the live initramfs keeps udev's name, so discovery reports ens2 for the placeholder eth0 row
  const resolveUdev = interfaceNameResolver([{ ifname: 'ens2', altnames: ['enp0s2'] }]);
  const commissioned = () => ({
    interfaces: [{ id: 'if-1', name: 'eth0', macAddress: MAC }],
    ipAddresses: [{ id: 'ip-1', address: ADDRESS, interfaceId: 'if-1' }],
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renames the placeholder row to the kernel name, keeping the MAC and the address, when lldp says enp0s2 and the rest say ens2', async () => {
    const harness = makeHarness(commissioned());
    const buffered: DeviceMutation = {};
    mergeMutations(buffered, { upserts: { interfaces: [{ name: 'enp0s2', lldpNeighborName: 'sw-1' }] } }, resolveUdev);
    mergeMutations(
      buffered,
      { upserts: { interfaces: [{ name: 'ens2', operstate: 'UP', linkOperUp: true }] } },
      resolveUdev,
    );
    mergeMutations(
      buffered,
      { upserts: { interfaces: [{ name: 'ens2', macAddress: MAC, speed: 10000 }] } },
      resolveUdev,
    );
    mergeMutations(
      buffered,
      { upserts: { interfaces: [{ name: 'ens2', ipAddresses: [ADDRESS, ADDRESS_V6] }] } },
      resolveUdev,
    );

    const result = await applyMutations(harness.prisma, DEVICE_ID, buffered, silentLogger, {
      resolveInterfaceName: resolveUdev,
    });

    expect(harness.interfaceCreate).not.toHaveBeenCalled();
    expect(harness.ifaceRows).toEqual([{ id: 'if-1', name: 'ens2', macAddress: MAC }]);
    expect(harness.interfaceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'if-1' },
        data: expect.objectContaining({ lldpNeighborName: 'sw-1', operstate: 'UP', speed: 10000 }),
      }),
    );
    expect(harness.ipRows).toEqual([
      { id: 'ip-1', address: ADDRESS, interfaceId: 'if-1' },
      { id: 'ip-2', address: ADDRESS_V6, interfaceId: 'if-1' },
    ]);
    expect(result.interfaceMacClashes).toEqual([]);
    expect(result.upsertCounts.interfaces).toBe(1);
  });

  // a row the old rule stored under a udev altname moves to the kernel name the first time the NIC reports it
  it('merges an upsert into the row written earlier this pass when its name resolves to the same NIC', async () => {
    const harness = makeHarness({
      interfaces: [{ id: 'if-1', name: 'enp0s2', macAddress: MAC }],
      ipAddresses: [{ id: 'ip-1', address: ADDRESS, interfaceId: 'if-1' }],
    });

    const result = await applyMutations(
      harness.prisma,
      DEVICE_ID,
      {
        upserts: {
          interfaces: [
            { name: 'enp0s2', lldpNeighborName: 'sw-1' },
            { name: 'ens2', macAddress: MAC, ipAddresses: [ADDRESS] },
          ],
        },
      },
      silentLogger,
      { resolveInterfaceName: resolveUdev },
    );

    expect(harness.interfaceCreate).not.toHaveBeenCalled();
    expect(harness.ifaceRows).toEqual([{ id: 'if-1', name: 'ens2', macAddress: MAC }]);
    expect(harness.ipRows).toEqual([{ id: 'ip-1', address: ADDRESS, interfaceId: 'if-1' }]);
    expect(result.interfaceMacClashes).toEqual([]);
  });

  it('still stores a MAC-less twin and reports the clash for two names the map does not relate', async () => {
    const harness = makeHarness(commissioned());

    const result = await applyMutations(
      harness.prisma,
      DEVICE_ID,
      {
        upserts: {
          interfaces: [
            { name: 'eth0', macAddress: MAC },
            { name: 'bond0', macAddress: MAC },
          ],
        },
      },
      silentLogger,
      { resolveInterfaceName: resolve },
    );

    expect(harness.ifaceRows).toEqual([
      { id: 'if-1', name: 'eth0', macAddress: MAC },
      { id: 'iface-1', name: 'bond0', macAddress: null },
    ]);
    expect(result.interfaceMacClashes).toEqual([{ owner: 'eth0', twin: 'bond0', macAddress: MAC }]);
  });

  it('never moves an address from the MAC-bearing row to a MAC-less twin', async () => {
    const harness = makeHarness(commissioned());

    const result = await applyMutations(
      harness.prisma,
      DEVICE_ID,
      {
        upserts: {
          interfaces: [
            { name: 'eth0', macAddress: MAC },
            { name: 'bond0', macAddress: MAC, ipAddresses: [ADDRESS] },
          ],
        },
      },
      silentLogger,
      { resolveInterfaceName: resolve },
    );

    expect(harness.ipRows).toEqual([{ id: 'ip-1', address: ADDRESS, interfaceId: 'if-1' }]);
    expect(harness.ifaceRows.find((row) => row.name === 'bond0')?.macAddress).toBeNull();
    expect(result.upsertCounts.ipAddresses).toBe(1);
  });

  it('hands an address back to the MAC-bearing row when a leftover MAC-less twin still holds it', async () => {
    const harness = makeHarness({
      interfaces: [
        { id: 'if-1', name: 'eth0', macAddress: MAC },
        { id: 'if-2', name: 'enp0s2', macAddress: null },
      ],
      ipAddresses: [{ id: 'ip-1', address: ADDRESS, interfaceId: 'if-2' }],
    });

    const result = await applyMutations(
      harness.prisma,
      DEVICE_ID,
      { upserts: { interfaces: [{ name: 'enp0s2', macAddress: MAC, ipAddresses: [ADDRESS] }] } },
      silentLogger,
      { resolveInterfaceName: resolve },
    );

    expect(harness.ifaceRows).toEqual([
      { id: 'if-1', name: 'eth0', macAddress: MAC },
      { id: 'if-2', name: 'enp0s2', macAddress: null },
    ]);
    expect(harness.ipRows).toEqual([{ id: 'ip-1', address: ADDRESS, interfaceId: 'if-1' }]);
    expect(result.interfaceMacClashes).toEqual([{ owner: 'eth0', twin: 'enp0s2', macAddress: MAC }]);
  });

  it("scopes discovered addresses to the device's zone", async () => {
    const harness = makeHarness(commissioned());

    await applyMutations(
      harness.prisma,
      DEVICE_ID,
      { upserts: { interfaces: [{ name: 'eth0', macAddress: MAC, ipAddresses: [ADDRESS] }] } },
      silentLogger,
    );

    expect(harness.queryRaw).toHaveBeenCalled();
    expect(harness.queryRaw.mock.calls.some(([query]) => query.values.includes('zone-1'))).toBe(true);
  });
});
