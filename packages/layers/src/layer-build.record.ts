import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import { type LayerBuild, LayerBuildStatus, type Prisma } from '@repo/database';
import { z } from 'zod';

const LayerBuildPersistenceSchema = z.object({
  id: z.string(),
  version: z.string(),
  env: z.string(),
  schemaVersion: z.number(),
  manifestUrl: z.string(),
  status: z.nativeEnum(LayerBuildStatus),
  error: z.string().nullable(),
  pipelineId: z.bigint().nullable(),
  generatedAt: z.date().nullable(),
  promotedFrom: z.string().nullable(),
  promotedAt: z.date().nullable(),
  promotedByPipelineId: z.bigint().nullable(),
  importedById: z.string().nullable(),
  importedAt: z.date(),
  updatedAt: z.date(),
});

export type LayerBuildSummary = {
  id: string;
  version: string;
  env: string;
  status: LayerBuildStatus;
  schemaVersion: number;
  createdAt: Date;
  isDefault: boolean;
  pinnedZoneCount: number;
};

export class LayerBuildRecord extends createActiveRecord(LayerBuildPersistenceSchema, 'layerBuild') {
  static async findById(id: string): Promise<LayerBuild | null> {
    return this._delegate().findUnique({ where: { id } });
  }

  static async listSummaries(): Promise<LayerBuildSummary[]> {
    const client = ActiveRecordRegistry.client;

    const [builds, settings, pinnedGroups] = await Promise.all([
      this._delegate().findMany({ orderBy: { importedAt: 'desc' } }),
      client.platformSettings.findUnique({ where: { id: 'singleton' }, select: { defaultLayerBuildId: true } }),
      client.zone.groupBy({
        by: ['layerBuildId'],
        where: { layerBuildId: { not: null }, deletedAt: null },
        _count: { _all: true },
      }),
    ]);

    const defaultBuildId = settings?.defaultLayerBuildId ?? null;
    const pinnedCountByBuild = new Map<string, number>();
    for (const group of pinnedGroups) {
      if (group.layerBuildId) pinnedCountByBuild.set(group.layerBuildId, group._count._all);
    }

    return builds.map((b) => ({
      id: b.id,
      version: b.version,
      env: b.env,
      status: b.status,
      schemaVersion: b.schemaVersion,
      createdAt: b.importedAt,
      isDefault: b.id === defaultBuildId,
      pinnedZoneCount: pinnedCountByBuild.get(b.id) ?? 0,
    }));
  }

  static async countPinnedZones(buildId: string, tx?: Prisma.TransactionClient): Promise<number> {
    const client = tx ?? ActiveRecordRegistry.client;
    return client.zone.count({ where: { layerBuildId: buildId, deletedAt: null } });
  }
}
