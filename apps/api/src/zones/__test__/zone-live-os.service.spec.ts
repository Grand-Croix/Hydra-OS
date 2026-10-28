import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@repo/database';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZoneLiveOsService } from '../zone-live-os.service';

const prisma = { zone: { findUnique: vi.fn(), update: vi.fn() }, layer: { findUnique: vi.fn() } };
const contextService = {
  organizationId: 'org-1',
  requirePermission: vi.fn(),
  buildAuditPayload: vi.fn().mockReturnValue({ triggeredBy: 'u1', triggeredByEmail: 'a@b.c' }),
};
const reader = {
  platformDefault: vi.fn().mockResolvedValue('brokkr-live'),
  options: vi.fn().mockResolvedValue([{ slug: 'brokkr-live-light', name: 'Brokkr Live OS Bundle (Light)' }]),
};
const republisher = { enqueue: vi.fn() };
const logger = { log: vi.fn() };

describe('ZoneLiveOsService', () => {
  let service: ZoneLiveOsService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new ZoneLiveOsService(
      prisma as never,
      contextService as never,
      reader as never,
      republisher as never,
      logger as never,
    );
  });

  it('returns the zone setting, the platform default and the options', async () => {
    prisma.zone.findUnique.mockResolvedValue({ liveLayer: { slug: 'brokkr-live-light' } });

    expect(await service.getZoneLiveOs('zone-1')).toEqual({
      liveOs: 'brokkr-live-light',
      platformDefault: 'brokkr-live',
      options: [{ slug: 'brokkr-live-light', name: 'Brokkr Live OS Bundle (Light)' }],
    });
    expect(contextService.requirePermission).toHaveBeenCalledWith('zone', 'read');
  });

  it('writes the zone live OS and republishes the zone', async () => {
    prisma.layer.findUnique.mockResolvedValue({ id: 'layer-light' });
    prisma.zone.update.mockResolvedValue({ liveLayer: { slug: 'brokkr-live-light' } });

    await service.updateZoneLiveOs('zone-1', { liveOs: 'brokkr-live-light' });

    expect(contextService.requirePermission).toHaveBeenCalledWith('zone', 'update');
    expect(prisma.zone.update).toHaveBeenCalledWith(expect.objectContaining({ data: { liveLayerId: 'layer-light' } }));
    expect(republisher.enqueue).toHaveBeenCalledWith({ level: 'zone', zoneId: 'zone-1' });
  });

  it('answers 404 for a zone outside the organization', async () => {
    prisma.zone.findUnique.mockResolvedValue(null);

    await expect(service.getZoneLiveOs('zone-x')).rejects.toThrow(NotFoundException);
  });

  it('answers 404 and republishes nothing when the update finds no zone in the organization', async () => {
    prisma.layer.findUnique.mockResolvedValue({ id: 'layer-live' });
    prisma.zone.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('not found', { code: 'P2025', clientVersion: 'test' }),
    );

    await expect(service.updateZoneLiveOs('zone-x', { liveOs: 'brokkr-live' })).rejects.toThrow(NotFoundException);
    expect(republisher.enqueue).not.toHaveBeenCalled();
  });
});
