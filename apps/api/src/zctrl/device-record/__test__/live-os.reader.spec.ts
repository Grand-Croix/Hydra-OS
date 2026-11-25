import { BadRequestException } from '@nestjs/common';
import {
  buildCommissionJobPayload,
  commissionBootOptions,
  commissionLiveLayerId,
} from 'src/utils/commission-job-payload';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveOsReader, requireLiveLayerId } from '../live-os.reader';

const prisma = {
  device: { findUnique: vi.fn() },
  zone: { findUnique: vi.fn() },
  platformSettings: { findUnique: vi.fn() },
  job: { findUnique: vi.fn() },
  layer: { findUnique: vi.fn(), findMany: vi.fn() },
};

describe('LiveOsReader', () => {
  let reader: LiveOsReader;

  beforeEach(() => {
    vi.resetAllMocks();
    prisma.platformSettings.findUnique.mockResolvedValue(null);
    reader = new LiveOsReader(prisma as never);
  });

  it('takes the server level over the zone and platform', async () => {
    prisma.device.findUnique.mockResolvedValue({
      server: { liveLayer: { slug: 'brokkr-live' } },
      zone: { liveLayer: { slug: 'brokkr-live-light' } },
    });

    expect(await reader.forDevice('device-1')).toEqual({ slug: 'brokkr-live', source: 'server' });
    expect(prisma.job.findUnique).not.toHaveBeenCalled();
  });

  it('reads the open Commission job for a device without a server row', async () => {
    prisma.device.findUnique.mockResolvedValue({ server: null, zone: { liveLayer: { slug: 'brokkr-live-light' } } });
    prisma.job.findUnique.mockResolvedValue({
      job: { zoneId: 'z', bmcMacAddress: 'm', bmcIp: null, liveLayerId: 'layer-full' },
    });
    prisma.layer.findUnique.mockResolvedValue({ slug: 'brokkr-live' });

    expect(await reader.forDevice('device-1')).toEqual({ slug: 'brokkr-live', source: 'commission' });
  });

  it('falls back to the zone, then the platform, then the default', async () => {
    prisma.device.findUnique.mockResolvedValue({ server: { liveLayer: null }, zone: { liveLayer: null } });
    expect(await reader.forDevice('device-1')).toEqual({ slug: 'brokkr-live', source: 'default' });

    prisma.platformSettings.findUnique.mockResolvedValue({ defaultLiveLayer: { slug: 'brokkr-live-light' } });
    expect(await reader.forZone('zone-1')).toEqual({ slug: 'brokkr-live-light', source: 'platform' });
  });

  it('lists only live OS layers as options', async () => {
    prisma.layer.findMany.mockResolvedValue([
      { slug: 'brokkr-live', name: 'Brokkr Live OS Bundle' },
      { slug: 'brokkr-live-light', name: 'Brokkr Live OS Bundle (Light)' },
    ]);

    expect(await reader.options()).toEqual([
      { slug: 'brokkr-live', name: 'Brokkr Live OS Bundle' },
      { slug: 'brokkr-live-light', name: 'Brokkr Live OS Bundle (Light)' },
    ]);
    expect(prisma.layer.findMany).toHaveBeenCalledWith({
      where: { slug: { in: ['brokkr-live', 'brokkr-live-light'] } },
      select: { slug: true, name: true },
      orderBy: { slug: 'asc' },
    });
  });

  it('refuses a live OS slug the catalog does not hold', async () => {
    prisma.layer.findUnique.mockResolvedValue(null);

    await expect(requireLiveLayerId(prisma as never, 'brokkr-live-light')).rejects.toThrow(BadRequestException);
  });
});

describe('commission job payload', () => {
  it('round-trips the boot options and tolerates a legacy string payload', () => {
    const payload = buildCommissionJobPayload({
      zoneId: 'z',
      bmcMac: 'm',
      bmcIp: null,
      liveLayerId: 'layer-1',
      ipxeBuildTarget: 'SNP',
      purgeTtys: true,
    });

    expect(commissionLiveLayerId(payload)).toBe('layer-1');
    expect(commissionLiveLayerId(JSON.stringify({ commission: {} }))).toBeNull();
    expect(commissionLiveLayerId(undefined)).toBeNull();
    expect(commissionBootOptions(payload)).toEqual({ liveLayerId: 'layer-1', ipxeBuildTarget: 'SNP', purgeTtys: true });
    expect(commissionBootOptions('legacy')).toEqual({ liveLayerId: null, ipxeBuildTarget: null, purgeTtys: null });
  });
});
