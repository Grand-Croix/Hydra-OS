import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import type { CreateManufacturerRequest, UpdateManufacturerRequest } from '@repo/api-client';
import type { PaginatedResult, PaginationQuery } from '@repo/database/pagination';
import { paginateQuery } from '@repo/database/pagination';
import { slugify } from '@repo/utils';
import { conflictOnUniqueViolation } from 'src/common/errors/unique-violation';
import { z } from 'zod';
import { manufacturerPaginationConfig } from './manufacturer.pagination';

const DUPLICATE_MESSAGE = 'A manufacturer with this name or slug already exists';

const ManufacturerPersistenceSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string().nullable(),
  description: z.string().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type ManufacturerRow = z.infer<typeof ManufacturerPersistenceSchema>;

// An all-punctuation name slugifies to '', which would collide with every other such name.
function deriveSlug(name: string): string {
  const slug = slugify(name);
  if (!slug) throw new BadRequestException(`Manufacturer name "${name}" produces an empty slug; supply one explicitly`);
  return slug;
}

export class ManufacturerRecord extends createActiveRecord(ManufacturerPersistenceSchema, 'manufacturer') {
  static async listPaginated(query: PaginationQuery): Promise<PaginatedResult<ManufacturerRecord>> {
    const result = await paginateQuery<ManufacturerRow>(this._delegate(), query, manufacturerPaginationConfig);
    return { ...result, data: result.data.map((row) => this.fromRow(row)) };
  }

  static async findByIdOrThrow(id: string): Promise<ManufacturerRecord> {
    const record = await this.findOne({ where: { id } });
    if (!record) throw new NotFoundException('Manufacturer not found');
    return record;
  }

  static async createOne(input: CreateManufacturerRequest): Promise<ManufacturerRecord> {
    const slug = input.slug || deriveSlug(input.name);
    await this.ensureNameUnique(input.name);
    await this.ensureSlugUnique(slug);
    const created = await conflictOnUniqueViolation(
      () =>
        this._delegate().create({
          data: { name: input.name, slug, description: input.description ?? undefined },
        }),
      DUPLICATE_MESSAGE,
    );
    return this.fromRow(created);
  }

  static async updateById(id: string, input: UpdateManufacturerRequest): Promise<ManufacturerRecord> {
    const delegate = this._delegate();
    const existing = await delegate.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Manufacturer not found');

    if (input.name !== undefined) await this.ensureNameUnique(input.name, id);
    // '' means "not supplied" (re-derive on rename); null still clears the slug.
    const slug = input.slug ? input.slug : input.slug === null ? null : input.name ? deriveSlug(input.name) : undefined;
    if (slug) await this.ensureSlugUnique(slug, id);

    const updated = await conflictOnUniqueViolation(
      () =>
        delegate.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(slug !== undefined ? { slug } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
          },
        }),
      DUPLICATE_MESSAGE,
    );
    return this.fromRow(updated);
  }

  static async deleteById(id: string): Promise<void> {
    const delegate = this._delegate();
    const existing = await delegate.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Manufacturer not found');
    const deviceModels = await ActiveRecordRegistry.client.deviceModel.count({ where: { manufacturerId: id } });
    if (deviceModels > 0) {
      throw new ConflictException(`Manufacturer has ${deviceModels} device model(s); delete or reassign them first`);
    }
    await delegate.delete({ where: { id } });
  }

  private static async ensureNameUnique(name: string, excludeId?: string) {
    const duplicate = await this._delegate().findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (duplicate) throw new ConflictException('A manufacturer with this name already exists');
  }

  private static async ensureSlugUnique(slug: string, excludeId?: string) {
    const duplicate = await this._delegate().findFirst({
      where: { slug, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (duplicate) throw new ConflictException('A manufacturer with this slug already exists');
  }
}
