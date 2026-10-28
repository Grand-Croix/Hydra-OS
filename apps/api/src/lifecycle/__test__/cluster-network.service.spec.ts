import { ClusterProviderRegistry, EastWestProviderRegistry, PLUGIN_EVENT_BUS } from '@hydrahost/plugin-sdk';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ZoneNetworkType } from '@repo/database';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClusterNetworkService } from '../cluster-network.service';

describe('ClusterNetworkService', () => {
  const prisma = {
    device: { findUnique: vi.fn() },
    deployment: { findUnique: vi.fn() },
    clusterDeployment: { findFirst: vi.fn() },
  };
  const eventBus = { emit: vi.fn(), on: vi.fn(), off: vi.fn() };
  const provider = { provider: 'netris', attach: vi.fn(), detach: vi.fn() };

  let service: ClusterNetworkService;

  beforeEach(async () => {
    vi.clearAllMocks();
    prisma.device.findUnique.mockResolvedValue({
      zoneId: 'zone-1',
      zone: { networkType: ZoneNetworkType.VPC },
      server: { vpcCapable: true },
    });
    prisma.deployment.findUnique.mockResolvedValue({ customerId: 'org-1' });
    prisma.clusterDeployment.findFirst.mockResolvedValue({ cluster: { provider: 'netris' } });
    vi.spyOn(ClusterProviderRegistry, 'resolve').mockReturnValue(provider);
    vi.spyOn(ClusterProviderRegistry, 'list').mockReturnValue([provider]);

    const moduleRef = await Test.createTestingModule({
      providers: [
        ClusterNetworkService,
        { provide: PrismaClient, useValue: prisma },
        { provide: PLUGIN_EVENT_BUS, useValue: eventBus },
        {
          provide: 'LoggerServiceClusterNetworkService',
          useValue: { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
        },
      ],
    }).compile();

    service = moduleRef.get(ClusterNetworkService);
  });

  it('fails closed on attach when a clusterable device has no deployment id', async () => {
    await expect(service.attach('', 'device-1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('fails closed on attach when a clusterable device deployment cannot be resolved', async () => {
    prisma.deployment.findUnique.mockResolvedValueOnce(null);

    await expect(service.attach('dep-missing', 'device-1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('keeps detach best-effort when deployment cannot be resolved', async () => {
    prisma.deployment.findUnique.mockResolvedValueOnce(null);

    await expect(service.detach('dep-missing', 'device-1')).resolves.toBeUndefined();
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  it('falls back to the only registered provider when cluster membership is missing on detach', async () => {
    prisma.clusterDeployment.findFirst.mockResolvedValueOnce(null);

    await expect(service.detach('dep-1', 'device-1')).resolves.toBeUndefined();

    expect(provider.detach).toHaveBeenCalledWith({
      deploymentId: 'dep-1',
      deviceId: 'device-1',
      organizationId: 'org-1',
    });
  });
});

describe('ClusterNetworkService with an east-west fabric provider', () => {
  const prisma = {
    device: { findUnique: vi.fn() },
    deployment: { findUnique: vi.fn() },
    clusterDeployment: { findFirst: vi.fn() },
  };
  const eventBus = { emit: vi.fn(), on: vi.fn(), off: vi.fn() };
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  const calls: string[] = [];
  const netris = {
    provider: 'netris',
    attach: vi.fn(async () => {
      calls.push('netris.attach');
      return { clusterId: 'netris-cluster' };
    }),
    detach: vi.fn(async () => {
      calls.push('netris.detach');
    }),
  };
  let ufmPendingReason: string | undefined;
  const ufm = {
    provider: 'ufm',
    attach: vi.fn(async () => {
      calls.push('ufm.attach');
      return {
        clusterId: 'ufm-cluster',
        ...(ufmPendingReason === undefined ? {} : { pendingReason: ufmPendingReason }),
      };
    }),
    detach: vi.fn(async () => {
      calls.push('ufm.detach');
    }),
  };

  let service: ClusterNetworkService;

  function deviceIn(
    networkType: ZoneNetworkType,
    eastWestNetworkType: string | null,
    vpcCapable = true,
    infinibandPartitionManager: string | null = 'BROKKR',
  ) {
    prisma.device.findUnique.mockResolvedValue({
      zoneId: 'zone-1',
      zone: { networkType, eastWestNetworkType, infinibandPartitionManager },
      server: { vpcCapable },
    });
  }

  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    calls.length = 0;
    ufmPendingReason = undefined;
    ClusterProviderRegistry.reset();
    EastWestProviderRegistry.reset();
    deviceIn(ZoneNetworkType.VPC, 'INFINIBAND');
    prisma.deployment.findUnique.mockResolvedValue({ customerId: 'org-1' });
    prisma.clusterDeployment.findFirst.mockResolvedValue({ cluster: { provider: 'netris' } });

    const moduleRef = await Test.createTestingModule({
      providers: [
        ClusterNetworkService,
        { provide: PrismaClient, useValue: prisma },
        { provide: PLUGIN_EVENT_BUS, useValue: eventBus },
        { provide: 'LoggerServiceClusterNetworkService', useValue: logger },
      ],
    }).compile();
    service = moduleRef.get(ClusterNetworkService);
  });

  afterEach(() => {
    ClusterProviderRegistry.reset();
    EastWestProviderRegistry.reset();
  });

  it('keeps netris as the single sdn provider when ufm is registered for infiniband', async () => {
    ClusterProviderRegistry.register(netris);
    EastWestProviderRegistry.register('INFINIBAND', ufm);

    await service.attach('dep-1', 'device-1');

    expect(calls).toEqual(['ufm.attach', 'netris.attach']);
    expect(ufm.attach).toHaveBeenCalledWith({
      deploymentId: 'dep-1',
      deviceId: 'device-1',
      organizationId: 'org-1',
      zoneId: 'zone-1',
    });
    expect(eventBus.emit).toHaveBeenCalledWith('cluster.attached', {
      deploymentId: 'dep-1',
      clusterId: 'netris-cluster',
      organizationId: 'org-1',
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('runs both detaches when both are registered', async () => {
    ClusterProviderRegistry.register(netris);
    EastWestProviderRegistry.register('INFINIBAND', ufm);

    await service.detach('dep-1', 'device-1');

    expect(calls).toEqual(['netris.detach', 'ufm.detach']);
  });

  it('attaches ufm in a flat infiniband zone with no sdn provider', async () => {
    deviceIn(ZoneNetworkType.FLAT, 'INFINIBAND', false);
    EastWestProviderRegistry.register('INFINIBAND', ufm);

    await expect(service.attach('dep-1', 'device-1')).resolves.toEqual({ pendingReason: null });

    expect(calls).toEqual(['ufm.attach']);
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  it('reports the fabric apply still pending after netris has attached', async () => {
    ufmPendingReason = 'waiting for the InfiniBand partition 0x1000 apply of host gpu-0001 to verify (plan p-1)';
    ClusterProviderRegistry.register(netris);
    EastWestProviderRegistry.register('INFINIBAND', ufm);

    await expect(service.attach('dep-1', 'device-1')).resolves.toEqual({ pendingReason: ufmPendingReason });

    expect(calls).toEqual(['ufm.attach', 'netris.attach']);
  });

  it('reports nothing pending when no fabric provider takes part', async () => {
    ClusterProviderRegistry.register(netris);

    await expect(service.attach('dep-1', 'device-1')).resolves.toEqual({ pendingReason: null });
  });

  it.each([null, 'ROCE', 'ETHERNET'])('never calls ufm in a zone whose east-west type is %s', async (type) => {
    deviceIn(ZoneNetworkType.FLAT, type, false);
    EastWestProviderRegistry.register('INFINIBAND', ufm);

    await service.attach('dep-1', 'device-1');
    await service.detach('dep-1', 'device-1');

    expect(calls).toEqual([]);
  });

  it.each([null, 'NETRIS'])(
    'never calls ufm in an infiniband zone whose partitions are managed by %s',
    async (manager) => {
      ClusterProviderRegistry.register(netris);
      EastWestProviderRegistry.register('INFINIBAND', ufm);
      deviceIn(ZoneNetworkType.VPC, 'INFINIBAND', true, manager);

      await service.attach('dep-1', 'device-1');
      await service.detach('dep-1', 'device-1');

      expect(calls).toEqual(['netris.attach', 'netris.detach']);
      expect(logger.log).toHaveBeenCalledWith(expect.stringContaining(`managed by ${manager ?? 'nobody'}`));
    },
  );

  it('still releases the fabric when the sdn detach lookup throws', async () => {
    ClusterProviderRegistry.register(netris);
    EastWestProviderRegistry.register('INFINIBAND', ufm);
    prisma.device.findUnique.mockRejectedValueOnce(new Error('database gone'));

    await expect(service.detach('dep-1', 'device-1')).resolves.toBeUndefined();

    expect(calls).toEqual(['ufm.detach']);
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('database gone'));
  });

  it('makes no extra query when no east-west provider is registered', async () => {
    deviceIn(ZoneNetworkType.FLAT, 'INFINIBAND', false);

    await service.attach('dep-1', 'device-1');
    await service.detach('dep-1', 'device-1');

    expect(prisma.device.findUnique).toHaveBeenCalledTimes(2);
    expect(prisma.deployment.findUnique).not.toHaveBeenCalled();
  });

  it('refuses the attach before netris runs when ufm refuses', async () => {
    ClusterProviderRegistry.register(netris);
    EastWestProviderRegistry.register('INFINIBAND', ufm);
    ufm.attach.mockRejectedValueOnce(new Error('Host gpu-1 has no InfiniBand GUIDs recorded'));

    await expect(service.attach('dep-1', 'device-1')).rejects.toThrow(/no InfiniBand GUIDs/);

    expect(netris.attach).not.toHaveBeenCalled();
    expect(ufm.detach).not.toHaveBeenCalled();
  });

  it('releases the ufm attach when netris then fails', async () => {
    ClusterProviderRegistry.register(netris);
    EastWestProviderRegistry.register('INFINIBAND', ufm);
    netris.attach.mockRejectedValueOnce(new Error('netris down'));

    await expect(service.attach('dep-1', 'device-1')).rejects.toThrow('netris down');

    expect(calls).toEqual(['ufm.attach', 'ufm.detach']);
  });

  it('fails the attach when the deployment cannot be resolved for ufm', async () => {
    deviceIn(ZoneNetworkType.FLAT, 'INFINIBAND', false);
    EastWestProviderRegistry.register('INFINIBAND', ufm);
    prisma.deployment.findUnique.mockResolvedValueOnce(null);

    await expect(service.attach('dep-missing', 'device-1')).rejects.toBeInstanceOf(NotFoundException);
    expect(ufm.attach).not.toHaveBeenCalled();
  });

  it('never lets a ufm detach failure block the wipe', async () => {
    deviceIn(ZoneNetworkType.FLAT, 'INFINIBAND', false);
    EastWestProviderRegistry.register('INFINIBAND', ufm);
    ufm.detach.mockRejectedValueOnce(new Error('bridge queue down'));

    await expect(service.detach('dep-1', 'device-1')).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('bridge queue down'));
  });
});
