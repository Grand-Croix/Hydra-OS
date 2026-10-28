import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HostPluginLiveOsSettings } from '../host-plugin-live-os-settings';

const prisma = { platformSettings: { upsert: vi.fn() }, layer: { findUnique: vi.fn() } };
const reader = {
  platformSlug: vi.fn(),
  platformDefault: vi.fn(),
  options: vi.fn().mockResolvedValue([{ slug: 'brokkr-live', name: 'Brokkr Live OS Bundle' }]),
};
const republisher = { enqueue: vi.fn() };
const logger = { log: vi.fn() };

describe('HostPluginLiveOsSettings', () => {
  let settings: HostPluginLiveOsSettings;

  beforeEach(() => {
    vi.clearAllMocks();
    settings = new HostPluginLiveOsSettings(prisma as never, reader as never, republisher as never, logger as never);
  });

  it('reports an unset platform default as null with the built-in effective live OS', async () => {
    reader.platformSlug.mockResolvedValue(null);
    reader.platformDefault.mockResolvedValue('brokkr-live');

    expect(await settings.getPlatformLiveOs()).toEqual({
      defaultLiveOs: null,
      effective: 'brokkr-live',
      options: [{ slug: 'brokkr-live', name: 'Brokkr Live OS Bundle' }],
    });
  });

  it('stores the platform default and republishes the zones without their own', async () => {
    prisma.layer.findUnique.mockResolvedValue({ id: 'layer-light' });
    reader.platformSlug.mockResolvedValue('brokkr-live-light');
    reader.platformDefault.mockResolvedValue('brokkr-live-light');

    await settings.setPlatformLiveOs({ liveOs: 'brokkr-live-light', triggeredByEmail: 'op@hydrahost.test' });

    expect(prisma.platformSettings.upsert).toHaveBeenCalledWith({
      where: { id: 'singleton' },
      create: { id: 'singleton', defaultLiveLayerId: 'layer-light' },
      update: { defaultLiveLayerId: 'layer-light' },
    });
    expect(republisher.enqueue).toHaveBeenCalledWith({ level: 'platform' });
  });

  it('refuses a slug that is not a live OS', async () => {
    await expect(
      settings.setPlatformLiveOs({ liveOs: 'ubuntu-24.04', triggeredByEmail: 'op@hydrahost.test' }),
    ).rejects.toThrow(BadRequestException);

    expect(prisma.platformSettings.upsert).not.toHaveBeenCalled();
  });
});
