import { NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZoneLiveOsService } from '../zone-live-os.service';

const ZONE_LIVE_OS = {
  liveOs: 'brokkr-live-light',
  platformDefault: 'brokkr-live',
  options: [{ slug: 'brokkr-live-light', name: 'Brokkr Live OS Bundle (Light)' }],
};
const contextService = {
  organizationId: 'org-1',
  requirePermission: vi.fn(),
  buildAuditPayload: vi.fn().mockReturnValue({ triggeredBy: 'u1', triggeredByEmail: 'a@b.c' }),
};
const store = { get: vi.fn(), set: vi.fn() };
const logger = { log: vi.fn() };

describe('ZoneLiveOsService', () => {
  let service: ZoneLiveOsService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new ZoneLiveOsService(contextService as never, store as never, logger as never);
  });

  it('reads the zone live OS inside the organization', async () => {
    store.get.mockResolvedValue(ZONE_LIVE_OS);

    expect(await service.getZoneLiveOs('zone-1')).toEqual(ZONE_LIVE_OS);
    expect(contextService.requirePermission).toHaveBeenCalledWith('zone', 'read');
    expect(store.get).toHaveBeenCalledWith('zone-1', 'org-1');
  });

  it('writes the zone live OS inside the organization and audits it', async () => {
    store.set.mockResolvedValue(ZONE_LIVE_OS);

    await service.updateZoneLiveOs('zone-1', { liveOs: 'brokkr-live-light' });

    expect(contextService.requirePermission).toHaveBeenCalledWith('zone', 'update');
    expect(store.set).toHaveBeenCalledWith('zone-1', 'brokkr-live-light', 'org-1');
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('set to brokkr-live-light'));
  });

  it('answers 404 for a zone outside the organization', async () => {
    store.get.mockResolvedValue(null);
    store.set.mockResolvedValue(null);

    await expect(service.getZoneLiveOs('zone-x')).rejects.toThrow(NotFoundException);
    await expect(service.updateZoneLiveOs('zone-x', { liveOs: null })).rejects.toThrow(NotFoundException);
  });
});
