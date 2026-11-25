// The zone live OS store, shared by the tenant zone route and the operator plugin.
import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZoneLiveOsStore } from '../zone-live-os.store';

const prisma = { zone: { findUnique: vi.fn(), updateMany: vi.fn() }, layer: { findUnique: vi.fn() } };
const reader = {
  platformDefault: vi.fn().mockResolvedValue('brokkr-live'),
  options: vi.fn().mockResolvedValue([{ slug: 'brokkr-live-light', name: 'Brokkr Live OS Bundle (Light)' }]),
};
const republisher = { enqueue: vi.fn() };

describe('ZoneLiveOsStore', () => {
  let store: ZoneLiveOsStore;

  beforeEach(() => {
    vi.clearAllMocks();
    store = new ZoneLiveOsStore(prisma as never, reader as never, republisher as never);
  });

  it('reads the zone setting with the platform default and the options, scoped to the organization', async () => {
    prisma.zone.findUnique.mockResolvedValue({ liveLayer: { slug: 'brokkr-live-light' } });

    expect(await store.get('zone-1', 'org-1')).toEqual({
      liveOs: 'brokkr-live-light',
      platformDefault: 'brokkr-live',
      options: [{ slug: 'brokkr-live-light', name: 'Brokkr Live OS Bundle (Light)' }],
    });
    expect(prisma.zone.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'zone-1', deletedAt: null, organizationId: 'org-1' } }),
    );
  });

  it('writes the setting in any organization and republishes the zone', async () => {
    prisma.layer.findUnique.mockResolvedValue({ id: 'layer-light' });
    prisma.zone.updateMany.mockResolvedValue({ count: 1 });

    expect((await store.set('zone-1', 'brokkr-live-light'))?.liveOs).toBe('brokkr-live-light');
    expect(prisma.zone.updateMany).toHaveBeenCalledWith({
      where: { id: 'zone-1', deletedAt: null },
      data: { liveLayerId: 'layer-light' },
    });
    expect(republisher.enqueue).toHaveBeenCalledWith({ level: 'zone', zoneId: 'zone-1' });
  });

  it('scopes the write to the organization when one is given', async () => {
    prisma.layer.findUnique.mockResolvedValue({ id: 'layer-light' });
    prisma.zone.updateMany.mockResolvedValue({ count: 1 });

    await store.set('zone-1', 'brokkr-live-light', 'org-1');

    expect(prisma.zone.updateMany).toHaveBeenCalledWith({
      where: { id: 'zone-1', deletedAt: null, organizationId: 'org-1' },
      data: { liveLayerId: 'layer-light' },
    });
  });

  it('returns null and republishes nothing for a missing zone', async () => {
    prisma.zone.updateMany.mockResolvedValue({ count: 0 });

    expect(await store.set('gone', null, 'org-1')).toBeNull();
    expect(republisher.enqueue).not.toHaveBeenCalled();
  });

  it('refuses a slug that is not a live OS', async () => {
    await expect(store.set('zone-1', 'ubuntu-24.04')).rejects.toThrow(BadRequestException);
    expect(prisma.zone.updateMany).not.toHaveBeenCalled();
  });
});
