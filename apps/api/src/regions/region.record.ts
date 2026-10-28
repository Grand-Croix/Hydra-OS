import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import type { CreateRegionRequest, UpdateRegionRequest } from '@repo/api-client';
import { Prisma } from '@repo/database';
import type { PaginatedResult, PaginationQuery } from '@repo/database/pagination';
import { paginateQuery } from '@repo/database/pagination';
import { slugify } from '@repo/utils';
import { conflictOnUniqueViolation } from 'src/common/errors/unique-violation';
import { z } from 'zod';
import { regionPaginationConfig } from './region.pagination';

const DUPLICATE_MESSAGE = 'A region with this name or slug already exists';

// `boundary` stays unknown so a corrupt stored geometry surfaces as an empty boundary, not a 500.
const RegionPersistenceSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  color: z.string().nullable(),
  centroidLat: z.number(),
  centroidLng: z.number(),
  priority: z.number().int(),
  boundary: z.unknown(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type RegionRow = z.infer<typeof RegionPersistenceSchema>;

function deriveSlug(name: string): string {
  const slug = slugify(name);
  if (!slug) throw new BadRequestException(`Region name "${name}" produces an empty slug; supply one explicitly`);
  return slug;
}

export class RegionRecord extends createActiveRecord(RegionPersistenceSchema, 'region') {
  static async listPaginated(query: PaginationQuery): Promise<PaginatedResult<RegionRecord>> {
    const result = await paginateQuery<RegionRow>(this._delegate(), query, regionPaginationConfig);
    return { ...result, data: result.data.map((row) => this.fromRow(row)) };
  }

  static async findByIdOrThrow(id: string, tx?: Prisma.TransactionClient): Promise<RegionRecord> {
    const record = await this.findOne({ where: { id } }, { tx });
    if (!record) throw new NotFoundException('Region not found');
    return record;
  }

  static async createOne(input: CreateRegionRequest, tx?: Prisma.TransactionClient): Promise<RegionRecord> {
    const slug = input.slug || deriveSlug(input.name);
    await this.ensureNameUnique(input.name, undefined, tx);
    await this.ensureSlugUnique(slug, undefined, tx);
    const created = await conflictOnUniqueViolation(
      () =>
        this._delegate(tx).create({
          data: {
            name: input.name,
            slug,
            description: input.description ?? null,
            color: input.color ?? null,
            centroidLat: input.centroidLat,
            centroidLng: input.centroidLng,
            priority: input.priority ?? 100,
            boundary: input.boundary,
          },
        }),
      DUPLICATE_MESSAGE,
    );
    return this.fromRow(created);
  }

  static async updateById(
    id: string,
    input: UpdateRegionRequest,
    tx?: Prisma.TransactionClient,
  ): Promise<RegionRecord> {
    const existing = await this.findByIdOrThrow(id, tx);
    if (input.name !== undefined) await this.ensureNameUnique(input.name, id, tx);

    // null re-derives from the (new) name; an omitted slug follows a rename.
    const slug =
      input.slug !== undefined
        ? input.slug || deriveSlug(input.name ?? existing.data.name)
        : input.name !== undefined
          ? deriveSlug(input.name)
          : undefined;
    if (slug !== undefined) await this.ensureSlugUnique(slug, id, tx);

    existing.set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(slug !== undefined ? { slug } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.color !== undefined ? { color: input.color } : {}),
      ...(input.centroidLat !== undefined ? { centroidLat: input.centroidLat } : {}),
      ...(input.centroidLng !== undefined ? { centroidLng: input.centroidLng } : {}),
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      ...(input.boundary !== undefined ? { boundary: input.boundary } : {}),
    });
    await conflictOnUniqueViolation(() => existing.save({ tx }), DUPLICATE_MESSAGE);
    return existing;
  }

  static deleteById(id: string): Promise<RegionRecord> {
    return ActiveRecordRegistry.transaction(async (tx) => {
      const existing = await this.findByIdOrThrow(id, tx);
      const zoneCount = await tx.zone.count({ where: { regionId: id, deletedAt: null } });
      if (zoneCount > 0) {
        throw new ConflictException(`Cannot delete region: ${String(zoneCount)} zone(s) still reference it`);
      }
      await existing.delete({ tx });
      return existing;
    });
  }

  private static async ensureNameUnique(name: string, excludeId?: string, tx?: Prisma.TransactionClient) {
    const duplicate = await this._delegate(tx).findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (duplicate) throw new ConflictException('A region with this name already exists');
  }

  private static async ensureSlugUnique(slug: string, excludeId?: string, tx?: Prisma.TransactionClient) {
    const duplicate = await this._delegate(tx).findFirst({
      where: { slug, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (duplicate) throw new ConflictException('A region with this slug already exists');
  }
}
