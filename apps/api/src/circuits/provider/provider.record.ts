import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { createActiveRecord } from '@repo/active-record';
import { SLUG_MESSAGE, isSlugUpdateAllowed } from '@repo/api-client';
import type { PaginatedResult, PaginationQuery } from '@repo/database/pagination';
import { paginateQuery } from '@repo/database/pagination';
import { z } from 'zod';
import { CircuitRecord } from '../circuit/circuit.record';
import { providerPaginationConfig } from './provider.pagination';

const ProviderPersistenceSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  comments: z.string().nullable(),
  _count: z.object({ circuits: z.number(), networks: z.number() }).optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

function providerInclude() {
  return { _count: { select: { circuits: { where: CircuitRecord.scopedWhere() }, networks: true } } };
}

export interface CreateProviderInput {
  name: string;
  slug: string;
  description?: string | null;
  comments?: string | null;
}

export interface UpdateProviderInput {
  name?: string;
  slug?: string;
  description?: string | null;
  comments?: string | null;
}

export class ProviderRecord extends createActiveRecord(ProviderPersistenceSchema, 'provider') {
  static async listPaginated(query: PaginationQuery): Promise<PaginatedResult<ProviderRecord>> {
    const result = await paginateQuery<z.infer<typeof ProviderPersistenceSchema>>(
      this._delegate(),
      query,
      providerPaginationConfig,
      { include: providerInclude() },
    );
    return {
      ...result,
      data: result.data.map((row) => this.fromRow(row)),
    };
  }

  static async findByIdOrThrow(id: string): Promise<ProviderRecord> {
    const record = await this.findOne({ where: { id }, include: providerInclude() });
    if (!record) {
      throw new NotFoundException('Provider not found');
    }
    return record;
  }

  static async createOne(input: CreateProviderInput): Promise<ProviderRecord> {
    await this.ensureSlugUnique(input.slug);

    const delegate = this._delegate();
    const created = await delegate.create({
      data: {
        name: input.name,
        slug: input.slug,
        description: input.description ?? undefined,
        comments: input.comments ?? undefined,
      },
    });

    return new this(created, 'persisted');
  }

  static async updateById(id: string, input: UpdateProviderInput): Promise<ProviderRecord> {
    const delegate = this._delegate();
    const existing = await delegate.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Provider not found');
    }

    if (!isSlugUpdateAllowed(input.slug, existing.slug)) {
      throw new BadRequestException(SLUG_MESSAGE);
    }

    if (input.slug !== undefined) {
      await this.ensureSlugUnique(input.slug, id);
    }

    const updated = await delegate.update({ where: { id }, data: input, include: providerInclude() });
    return new this(updated, 'persisted');
  }

  static async deleteById(id: string): Promise<void> {
    const delegate = this._delegate();
    const existing = await delegate.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Provider not found');
    }
    await delegate.delete({ where: { id } });
  }

  private static async ensureSlugUnique(slug: string, excludeId?: string) {
    const delegate = this._delegate();
    const existing = await delegate.findFirst({
      where: { slug, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (existing) {
      throw new ConflictException('Provider slug must be unique');
    }
  }
}
