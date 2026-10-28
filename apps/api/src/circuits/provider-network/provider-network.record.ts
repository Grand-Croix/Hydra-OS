import { ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import { providerNetworkCircuitCounts } from '@repo/database';
import type { PaginatedResult, PaginationQuery } from '@repo/database/pagination';
import { paginateQuery } from '@repo/database/pagination';
import { NameSummaryRowSchema, nameSummarySelect } from 'src/common/summary-select';
import { z } from 'zod';
import { CircuitRecord } from '../circuit/circuit.record';
import { ProviderRecord } from '../provider/provider.record';
import { providerNetworkPaginationConfig } from './provider-network.pagination';

const ProviderNetworkPersistenceSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  comments: z.string().nullable(),
  providerId: z.string(),
  provider: NameSummaryRowSchema,
  createdAt: z.date(),
  updatedAt: z.date(),
});

const providerNetworkInclude = { provider: { select: nameSummarySelect } } as const;

export interface CreateProviderNetworkInput {
  name: string;
  description?: string | null;
  comments?: string | null;
  providerId: string;
}

export interface UpdateProviderNetworkInput {
  name?: string;
  description?: string | null;
  comments?: string | null;
  providerId?: string;
}

export class ProviderNetworkRecord extends createActiveRecord(ProviderNetworkPersistenceSchema, 'providerNetwork') {
  static async listPaginated(query: PaginationQuery): Promise<PaginatedResult<ProviderNetworkRecord>> {
    const result = await paginateQuery<z.infer<typeof ProviderNetworkPersistenceSchema>>(
      this._delegate(),
      query,
      providerNetworkPaginationConfig,
      { include: providerNetworkInclude },
    );
    return {
      ...result,
      data: result.data.map((row) => this.fromRow(row)),
    };
  }

  static async findByIdOrThrow(id: string): Promise<ProviderNetworkRecord> {
    const record = await this.findOne({ where: { id }, include: providerNetworkInclude });
    if (!record) {
      throw new NotFoundException('Provider network not found');
    }
    return record;
  }

  static async createOne(input: CreateProviderNetworkInput): Promise<ProviderNetworkRecord> {
    await ProviderRecord.findByIdOrThrow(input.providerId);
    await this.ensureNameUniquePerProvider(input.providerId, input.name);

    const delegate = this._delegate();
    const created = await delegate.create({
      data: {
        name: input.name,
        description: input.description ?? undefined,
        comments: input.comments ?? undefined,
        providerId: input.providerId,
      },
      include: providerNetworkInclude,
    });

    return new this(created, 'persisted');
  }

  static async updateById(id: string, input: UpdateProviderNetworkInput): Promise<ProviderNetworkRecord> {
    const delegate = this._delegate();
    const existing = await delegate.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Provider network not found');
    }

    if (input.providerId !== undefined && input.providerId !== existing.providerId) {
      await ProviderRecord.findByIdOrThrow(input.providerId);
    }
    if (input.name !== undefined || input.providerId !== undefined) {
      await this.ensureNameUniquePerProvider(input.providerId ?? existing.providerId, input.name ?? existing.name, id);
    }

    const updated = await delegate.update({ where: { id }, data: input, include: providerNetworkInclude });
    return new this(updated, 'persisted');
  }

  static async deleteById(id: string): Promise<void> {
    const delegate = this._delegate();
    const existing = await delegate.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Provider network not found');
    }
    await delegate.delete({ where: { id } });
  }

  static circuitCounts(ids: string[]): Promise<Map<string, number>> {
    return providerNetworkCircuitCounts(ActiveRecordRegistry.client, ids, CircuitRecord.scopedWhere());
  }

  private static async ensureNameUniquePerProvider(providerId: string, name: string, excludeId?: string) {
    const delegate = this._delegate();
    const existing = await delegate.findFirst({
      where: { providerId, name, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (existing) {
      throw new ConflictException('Provider network name must be unique per provider');
    }
  }
}
