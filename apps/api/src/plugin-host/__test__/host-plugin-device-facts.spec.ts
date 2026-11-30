// Proves the PLUGIN_DEVICE_FACTS reader maps a device row to DeviceFacts, gives null for a missing device and throws on a failed read.
import { ActiveRecordRegistry } from '@repo/active-record';
import { Prisma } from '@repo/database';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HostPluginDeviceFacts } from '../host-plugin-device-facts';

const facts = new HostPluginDeviceFacts();

const findUnique = vi.fn();

function withClient() {
  ActiveRecordRegistry.configureForTest({ device: { findUnique } }, null);
}

const ROW = {
  role: 'Server',
  status: 'ACTIVE',
  zoneId: 'zone-1',
  supplierId: 'org-supplier-1',
  architecture: 'x86_64',
  createdAt: new Date('2026-01-15T00:00:00.000Z'),
  deviceModel: { model: 'SYS-821GE-TNHR', manufacturer: { name: 'Supermicro' } },
  server: {
    id: 'server-1',
    serverRole: 'compute',
    lifecycleStatus: 'INVENTORY',
    powerStatus: 'On',
    teeCapable: 'CAPABLE',
    teeEnabled: false,
    vpcCapable: true,
    ecoMode: false,
    isListed: true,
    isInterruptible: false,
    hourlyPrice: new Prisma.Decimal(24),
    floorHourlyPrice: new Prisma.Decimal(18.5),
  },
  cpus: [
    { vendor: 'Intel', model: 'Intel Xeon Platinum 8480+', coreCount: 56 },
    { vendor: 'Intel', model: 'Intel Xeon Platinum 8480+', coreCount: 56 },
  ],
  gpus: [
    { vendor: 'NVIDIA', model: 'NVIDIA H100 80GB HBM3', architecture: 'Hopper', memoryTotalMb: 81_559 },
    ...Array(7).fill({ vendor: 'NVIDIA', model: 'x', architecture: 'Hopper', memoryTotalMb: 1 }),
  ],
  memoryConfig: { totalSizeMb: 2_097_152 },
  storageDrives: [{ sizeBytes: 3_840_000_000_000n }, { sizeBytes: 3_840_000_000_000n }],
};

describe('HostPluginDeviceFacts', () => {
  afterEach(() => {
    findUnique.mockReset();
  });

  it('maps the device row to its state, placement, hardware, features and listed prices', async () => {
    withClient();
    findUnique.mockResolvedValue(ROW);

    await expect(facts.read('device-1')).resolves.toEqual({
      serverId: 'server-1',
      role: 'Server',
      serverRole: 'compute',
      status: 'ACTIVE',
      lifecycleStatus: 'INVENTORY',
      powerStatus: 'On',
      zoneId: 'zone-1',
      supplierOrganizationId: 'org-supplier-1',
      vendor: 'Supermicro',
      model: 'SYS-821GE-TNHR',
      architecture: 'x86_64',
      cpuVendor: 'Intel',
      cpuModel: 'Intel Xeon Platinum 8480+',
      cpuCount: 2,
      cpuCores: 112,
      gpuVendor: 'NVIDIA',
      gpuModel: 'NVIDIA H100 80GB HBM3',
      gpuArchitecture: 'Hopper',
      gpuCount: 8,
      gpuMemoryMb: 81_559,
      memoryMb: 2_097_152,
      storageDriveCount: 2,
      storageBytes: 7_680_000_000_000,
      teeCapable: 'CAPABLE',
      teeEnabled: false,
      vpcCapable: true,
      ecoMode: false,
      isListed: true,
      isInterruptible: false,
      hourlyPrice: 24,
      floorHourlyPrice: 18.5,
      createdAt: '2026-01-15T00:00:00.000Z',
    });
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'device-1' } }));
  });

  it('reads null core counts and empty hardware as unknown, not zero', async () => {
    withClient();
    findUnique.mockResolvedValue({
      ...ROW,
      deviceModel: null,
      server: null,
      cpus: [{ model: 'QEMU', coreCount: null }],
      gpus: [],
      memoryConfig: null,
      storageDrives: [],
    });

    await expect(facts.read('device-1')).resolves.toMatchObject({
      serverId: null,
      lifecycleStatus: null,
      powerStatus: null,
      isListed: null,
      vendor: null,
      cpuCount: 1,
      cpuCores: null,
      gpuModel: null,
      gpuCount: 0,
      memoryMb: null,
      storageBytes: 0,
      hourlyPrice: null,
    });
  });

  it('gives null for a missing device and throws when the read fails', async () => {
    withClient();
    findUnique.mockResolvedValue(null);
    await expect(facts.read('device-gone')).resolves.toBeNull();

    findUnique.mockRejectedValue(new Error('connection lost'));
    await expect(facts.read('device-1')).rejects.toThrow('connection lost');
  });
});
