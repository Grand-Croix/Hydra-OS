import { Prisma } from '@repo/database';
import { describe, expect, it, vi } from 'vitest';

import { NetrisClusterProvider } from '../netris-cluster.provider';

describe('NetrisClusterProvider', () => {
  it('runs assign when attach resumes with linked IPs', async () => {
    const db = {
      deployment: {
        findUnique: vi.fn().mockResolvedValueOnce({
          privateIpAddressId: 'ip-private-1',
          publicIpAddressId: 'ip-public-1',
        }),
      },
      cluster: {
        findFirst: vi.fn(),
        create: vi.fn(),
      },
      clusterDeployment: {
        findFirst: vi.fn().mockResolvedValueOnce({ clusterId: 'cluster-1' }),
        upsert: vi.fn().mockResolvedValueOnce(undefined),
      },
      device: { findUnique: vi.fn() },
    };
    const vpcService = { ensureVpc: vi.fn().mockResolvedValueOnce({}) };
    const deviceService = {
      assertDeviceMapped: vi.fn().mockResolvedValueOnce(undefined),
      assign: vi.fn().mockResolvedValueOnce(undefined),
      unassign: vi.fn(),
    };
    const provider = Reflect.construct(NetrisClusterProvider, [db, vpcService, deviceService]);

    await expect(
      provider.attach({
        deploymentId: 'dep-1',
        deviceId: 'device-1',
        organizationId: 'org-1',
        zoneId: 'zone-1',
      }),
    ).resolves.toEqual({ clusterId: 'cluster-1' });

    expect(deviceService.assign).toHaveBeenCalledWith({
      deploymentId: 'dep-1',
      deviceId: 'device-1',
      organizationId: 'org-1',
      zoneId: 'zone-1',
      clusterId: 'cluster-1',
      vpc: {},
    });
    expect(db.cluster.findFirst).not.toHaveBeenCalled();
    expect(db.cluster.create).not.toHaveBeenCalled();
  });

  it('detaches using device zone fallback when cluster membership is missing', async () => {
    const db = {
      deployment: { findUnique: vi.fn() },
      cluster: { findFirst: vi.fn(), create: vi.fn() },
      clusterDeployment: { findFirst: vi.fn().mockResolvedValueOnce(null), upsert: vi.fn() },
      device: { findUnique: vi.fn().mockResolvedValueOnce({ zoneId: 'zone-1' }) },
    };
    const vpcService = { ensureVpc: vi.fn() };
    const deviceService = {
      assertDeviceMapped: vi.fn(),
      assign: vi.fn(),
      unassign: vi.fn().mockResolvedValueOnce(undefined),
    };
    const provider = Reflect.construct(NetrisClusterProvider, [db, vpcService, deviceService]);

    await expect(
      provider.detach({
        deploymentId: 'dep-1',
        deviceId: 'device-1',
        organizationId: 'org-1',
      }),
    ).resolves.toBeUndefined();

    expect(deviceService.unassign).toHaveBeenCalledWith('dep-1', 'device-1', 'org-1', 'zone-1');
  });

  it('rolls back assignment if clusterDeployment upsert fails after assign', async () => {
    const db = {
      deployment: {
        findUnique: vi.fn().mockResolvedValueOnce({ privateIpAddressId: null, publicIpAddressId: null }),
      },
      cluster: {
        findFirst: vi.fn().mockResolvedValueOnce({ id: 'cluster-1' }),
        create: vi.fn(),
      },
      clusterDeployment: {
        findFirst: vi.fn(),
        upsert: vi.fn().mockRejectedValueOnce(new Error('membership write failed')),
      },
      device: { findUnique: vi.fn() },
    };
    const vpcService = { ensureVpc: vi.fn().mockResolvedValueOnce({}) };
    const deviceService = {
      assertDeviceMapped: vi.fn().mockResolvedValueOnce(undefined),
      assign: vi.fn().mockResolvedValueOnce(undefined),
      unassign: vi.fn().mockResolvedValueOnce(undefined),
    };
    const provider = Reflect.construct(NetrisClusterProvider, [db, vpcService, deviceService]);

    await expect(
      provider.attach({
        deploymentId: 'dep-1',
        deviceId: 'device-1',
        organizationId: 'org-1',
        zoneId: 'zone-1',
      }),
    ).rejects.toThrow('membership write failed');

    expect(deviceService.unassign).toHaveBeenCalledWith('dep-1', 'device-1', 'org-1', 'zone-1', 'cluster-1');
  });

  it('rolls back assignment when assign throws before cluster membership write', async () => {
    const db = {
      deployment: {
        findUnique: vi.fn().mockResolvedValueOnce({ privateIpAddressId: null, publicIpAddressId: null }),
      },
      cluster: {
        findFirst: vi.fn().mockResolvedValueOnce({ id: 'cluster-1' }),
        create: vi.fn(),
      },
      clusterDeployment: {
        findFirst: vi.fn(),
        upsert: vi.fn(),
      },
      device: { findUnique: vi.fn() },
    };
    const vpcService = { ensureVpc: vi.fn().mockResolvedValueOnce({}) };
    const deviceService = {
      assertDeviceMapped: vi.fn().mockResolvedValueOnce(undefined),
      assign: vi.fn().mockRejectedValueOnce(new Error('assign failed')),
      unassign: vi.fn().mockResolvedValueOnce(undefined),
    };
    const provider = Reflect.construct(NetrisClusterProvider, [db, vpcService, deviceService]);

    await expect(
      provider.attach({
        deploymentId: 'dep-1',
        deviceId: 'device-1',
        organizationId: 'org-1',
        zoneId: 'zone-1',
      }),
    ).rejects.toThrow('assign failed');

    expect(db.clusterDeployment.upsert).not.toHaveBeenCalled();
    expect(deviceService.unassign).toHaveBeenCalledWith('dep-1', 'device-1', 'org-1', 'zone-1', 'cluster-1');
  });

  it('preserves the original attach failure when rollback unassign also fails', async () => {
    const db = {
      deployment: {
        findUnique: vi.fn().mockResolvedValueOnce({ privateIpAddressId: null, publicIpAddressId: null }),
      },
      cluster: {
        findFirst: vi.fn().mockResolvedValueOnce({ id: 'cluster-1' }),
        create: vi.fn(),
      },
      clusterDeployment: {
        findFirst: vi.fn(),
        upsert: vi.fn(),
      },
      device: { findUnique: vi.fn() },
    };
    const vpcService = { ensureVpc: vi.fn().mockResolvedValueOnce({}) };
    const deviceService = {
      assertDeviceMapped: vi.fn().mockResolvedValueOnce(undefined),
      assign: vi.fn().mockRejectedValueOnce(new Error('assign failed')),
      unassign: vi.fn().mockRejectedValueOnce(new Error('rollback failed')),
    };
    const provider = Reflect.construct(NetrisClusterProvider, [db, vpcService, deviceService]);

    await expect(
      provider.attach({
        deploymentId: 'dep-1',
        deviceId: 'device-1',
        organizationId: 'org-1',
        zoneId: 'zone-1',
      }),
    ).rejects.toThrow('assign failed');

    expect(deviceService.unassign).toHaveBeenCalledWith('dep-1', 'device-1', 'org-1', 'zone-1', 'cluster-1');
  });

  it('reuses the raced cluster when concurrent create hits unique scope', async () => {
    const duplicateClusterScope = new Prisma.PrismaClientKnownRequestError('Unique constraint failed.', {
      code: 'P2002',
      clientVersion: 'test',
      meta: { target: 'Cluster_active_org_zone_provider_unique' },
    });
    const db = {
      deployment: {
        findUnique: vi.fn().mockResolvedValueOnce({ privateIpAddressId: null, publicIpAddressId: null }),
      },
      cluster: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'cluster-raced' }),
        create: vi.fn().mockRejectedValueOnce(duplicateClusterScope),
      },
      clusterDeployment: {
        findFirst: vi.fn(),
        upsert: vi.fn().mockResolvedValueOnce(undefined),
      },
      device: { findUnique: vi.fn() },
    };
    const vpcService = { ensureVpc: vi.fn().mockResolvedValueOnce({}) };
    const deviceService = {
      assertDeviceMapped: vi.fn().mockResolvedValueOnce(undefined),
      assign: vi.fn().mockResolvedValueOnce(undefined),
      unassign: vi.fn(),
    };
    const provider = Reflect.construct(NetrisClusterProvider, [db, vpcService, deviceService]);

    await expect(
      provider.attach({
        deploymentId: 'dep-1',
        deviceId: 'device-1',
        organizationId: 'org-1',
        zoneId: 'zone-1',
      }),
    ).resolves.toEqual({ clusterId: 'cluster-raced' });

    expect(db.cluster.create).toHaveBeenCalledTimes(1);
    expect(vpcService.ensureVpc).toHaveBeenCalledWith('cluster-raced', 'org-1', 'zone-1');
  });

  it('reuses the raced cluster when the pg driver adapter reports the unique violation', async () => {
    // Shape the pg driver adapter gives a model create's unique violation: no meta.target, no error.cause.
    const duplicateClusterScope = new Prisma.PrismaClientKnownRequestError('Unique constraint failed.', {
      code: 'P2002',
      clientVersion: 'test',
      meta: {
        modelName: 'Cluster',
        driverAdapterError: {
          name: 'DriverAdapterError',
          cause: {
            originalCode: '23505',
            originalMessage: 'duplicate key value violates unique constraint "Cluster_active_org_zone_provider_unique"',
            kind: 'UniqueConstraintViolation',
            constraint: { fields: ['"organizationId"', '"zoneId"', 'provider'] },
          },
        },
      },
    });
    const db = {
      deployment: {
        findUnique: vi.fn().mockResolvedValueOnce({ privateIpAddressId: null, publicIpAddressId: null }),
      },
      cluster: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'cluster-raced' }),
        create: vi.fn().mockRejectedValueOnce(duplicateClusterScope),
      },
      clusterDeployment: {
        findFirst: vi.fn(),
        upsert: vi.fn().mockResolvedValueOnce(undefined),
      },
      device: { findUnique: vi.fn() },
    };
    const vpcService = { ensureVpc: vi.fn().mockResolvedValueOnce({}) };
    const deviceService = {
      assertDeviceMapped: vi.fn().mockResolvedValueOnce(undefined),
      assign: vi.fn().mockResolvedValueOnce(undefined),
      unassign: vi.fn(),
    };
    const provider = Reflect.construct(NetrisClusterProvider, [db, vpcService, deviceService]);

    await expect(
      provider.attach({
        deploymentId: 'dep-1',
        deviceId: 'device-1',
        organizationId: 'org-1',
        zoneId: 'zone-1',
      }),
    ).resolves.toEqual({ clusterId: 'cluster-raced' });

    expect(vpcService.ensureVpc).toHaveBeenCalledWith('cluster-raced', 'org-1', 'zone-1');
  });

  it('ignores a soft-deleted cluster membership when resuming attach', async () => {
    const db = {
      deployment: {
        findUnique: vi.fn().mockResolvedValueOnce({ privateIpAddressId: 'ip-private-1', publicIpAddressId: null }),
      },
      cluster: { findFirst: vi.fn(), create: vi.fn() },
      clusterDeployment: { findFirst: vi.fn().mockResolvedValueOnce(null), upsert: vi.fn() },
      device: { findUnique: vi.fn() },
    };
    const deviceService = {
      assertDeviceMapped: vi.fn().mockResolvedValueOnce(undefined),
      assign: vi.fn(),
      unassign: vi.fn(),
    };
    const provider = Reflect.construct(NetrisClusterProvider, [db, { ensureVpc: vi.fn() }, deviceService]);

    await expect(
      provider.attach({ deploymentId: 'dep-1', deviceId: 'device-1', organizationId: 'org-1', zoneId: 'zone-1' }),
    ).rejects.toThrow('already has assigned IPs but no active cluster membership');
    expect(db.clusterDeployment.findFirst).toHaveBeenCalledWith({
      where: { deploymentId: 'dep-1', cluster: { dateDeleted: null } },
      select: { clusterId: true },
    });
  });

  it('ignores a soft-deleted cluster membership when detaching', async () => {
    const db = {
      deployment: { findUnique: vi.fn() },
      cluster: { findFirst: vi.fn(), create: vi.fn() },
      clusterDeployment: { findFirst: vi.fn().mockResolvedValueOnce(null), upsert: vi.fn() },
      device: { findUnique: vi.fn().mockResolvedValueOnce({ zoneId: 'zone-1' }) },
    };
    const deviceService = {
      assertDeviceMapped: vi.fn(),
      assign: vi.fn(),
      unassign: vi.fn().mockResolvedValueOnce(undefined),
    };
    const provider = Reflect.construct(NetrisClusterProvider, [db, { ensureVpc: vi.fn() }, deviceService]);

    await provider.detach({ deploymentId: 'dep-1', deviceId: 'device-1', organizationId: 'org-1' });

    expect(db.clusterDeployment.findFirst).toHaveBeenCalledWith({
      where: { deploymentId: 'dep-1', cluster: { dateDeleted: null } },
      select: { cluster: { select: { zoneId: true } } },
    });
  });
});
