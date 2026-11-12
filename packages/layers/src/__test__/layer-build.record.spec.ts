import { ActiveRecordRegistry } from '@repo/active-record';
import { LayerBuildStatus } from '@repo/database';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LayerBuildRecord } from '../layer-build.record';

describe('LayerBuildRecord', () => {
  const mockDelegate = {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const platformSettings = { findUnique: vi.fn() };
  const zone = { groupBy: vi.fn(), count: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    ActiveRecordRegistry.configureForTest({ layerBuild: mockDelegate, platformSettings, zone });
  });

  afterEach(() => vi.clearAllMocks());

  describe('findById', () => {
    it('returns the build row for a primary key', async () => {
      const row = { id: 'build-1', status: LayerBuildStatus.READY };
      mockDelegate.findUnique.mockResolvedValue(row);

      await expect(LayerBuildRecord.findById('build-1')).resolves.toEqual(row);
      expect(mockDelegate.findUnique).toHaveBeenCalledWith({ where: { id: 'build-1' } });
    });

    it('returns null when the build does not exist', async () => {
      mockDelegate.findUnique.mockResolvedValue(null);
      await expect(LayerBuildRecord.findById('missing')).resolves.toBeNull();
    });
  });

  describe('listSummaries', () => {
    const build = (id: string, importedAt: string) => ({
      id,
      version: `v-${id}`,
      env: 'prod',
      status: LayerBuildStatus.READY,
      schemaVersion: 7,
      importedAt: new Date(importedAt),
    });

    it('listSummaries marks the default build and counts pinned zones per build', async () => {
      mockDelegate.findMany.mockResolvedValue([build('b2', '2026-02-01'), build('b1', '2026-01-01')]);
      platformSettings.findUnique.mockResolvedValue({ defaultLayerBuildId: 'b1' });
      zone.groupBy.mockResolvedValue([{ layerBuildId: 'b2', _count: { _all: 3 } }]);

      await expect(LayerBuildRecord.listSummaries()).resolves.toEqual([
        {
          id: 'b2',
          version: 'v-b2',
          env: 'prod',
          status: LayerBuildStatus.READY,
          schemaVersion: 7,
          createdAt: new Date('2026-02-01'),
          isDefault: false,
          pinnedZoneCount: 3,
        },
        {
          id: 'b1',
          version: 'v-b1',
          env: 'prod',
          status: LayerBuildStatus.READY,
          schemaVersion: 7,
          createdAt: new Date('2026-01-01'),
          isDefault: true,
          pinnedZoneCount: 0,
        },
      ]);
    });

    it('listSummaries gives builds without pins a zero count and orders newest import first', async () => {
      mockDelegate.findMany.mockResolvedValue([build('b1', '2026-01-01')]);
      platformSettings.findUnique.mockResolvedValue(null);
      zone.groupBy.mockResolvedValue([]);

      const [summary] = await LayerBuildRecord.listSummaries();

      expect(summary).toMatchObject({ id: 'b1', isDefault: false, pinnedZoneCount: 0 });
      expect(mockDelegate.findMany).toHaveBeenCalledWith({ orderBy: { importedAt: 'desc' } });
    });

    it('listSummaries excludes soft-deleted zones from pinned counts', async () => {
      mockDelegate.findMany.mockResolvedValue([]);
      platformSettings.findUnique.mockResolvedValue(null);
      zone.groupBy.mockResolvedValue([]);

      await LayerBuildRecord.listSummaries();

      expect(zone.groupBy).toHaveBeenCalledWith({
        by: ['layerBuildId'],
        where: { layerBuildId: { not: null }, deletedAt: null },
        _count: { _all: true },
      });
    });
  });

  describe('countPinnedZones', () => {
    it('countPinnedZones reads through the given transaction client', async () => {
      const tx = { zone: { count: vi.fn().mockResolvedValue(2) } };

      await expect(LayerBuildRecord.countPinnedZones('b1', tx as never)).resolves.toBe(2);
      expect(tx.zone.count).toHaveBeenCalledWith({ where: { layerBuildId: 'b1', deletedAt: null } });
      expect(zone.count).not.toHaveBeenCalled();
    });

    it('countPinnedZones without a transaction counts non-deleted zones on the registry client', async () => {
      zone.count.mockResolvedValue(4);

      await expect(LayerBuildRecord.countPinnedZones('b1')).resolves.toBe(4);
      expect(zone.count).toHaveBeenCalledWith({ where: { layerBuildId: 'b1', deletedAt: null } });
    });
  });
});
