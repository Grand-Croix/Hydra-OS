import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import type { Prisma } from '@repo/database';
import type { PaginatedResult, PaginationQuery } from '@repo/database/pagination';
import { paginateQuery } from '@repo/database/pagination';
import { prefixListRuleViolation } from '@repo/utils';
import { NameSummaryRowSchema, nameSummarySelect } from 'src/common/summary-select';
import { z } from 'zod';
import { lockPrefixListRules, PrefixListRulePersistenceSchema } from '../prefix-list-rule/prefix-list-rule.record';
import { prefixListPaginationConfig } from './prefix-list.pagination';

export const prefixListInclude = {
  organization: { select: nameSummarySelect },
  rules: { orderBy: { sequence: 'asc' as const } },
};

export const PrefixListPersistenceSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  family: z.string().nullable(),
  organizationId: z.string().nullable(),
  organization: NameSummaryRowSchema.nullable(),
  rules: z.array(PrefixListRulePersistenceSchema),
  createdAt: z.date(),
  updatedAt: z.date(),
});

const prefixListListInclude = {
  organization: { select: nameSummarySelect },
  _count: { select: { rules: true } },
};

export const PrefixListListRowSchema = PrefixListPersistenceSchema.omit({ rules: true }).extend({
  _count: z.object({ rules: z.number() }),
});
export type PrefixListListRow = z.infer<typeof PrefixListListRowSchema>;

export interface CreatePrefixListInput {
  name: string;
  description?: string | null;
  family?: string | null;
}

export interface UpdatePrefixListInput {
  name?: string;
  description?: string | null;
  family?: string | null;
}

export class PrefixListRecord extends createActiveRecord(PrefixListPersistenceSchema, 'prefixList', {
  tenantField: 'organizationId',
  actions: { read: 'network:read', create: 'network:create', update: 'network:update', delete: 'network:delete' },
}) {
  static async listPaginated(query: PaginationQuery): Promise<PaginatedResult<PrefixListListRow>> {
    this.requireAction('read');
    const page = await paginateQuery<unknown>(this._delegate(), query, prefixListPaginationConfig, {
      include: prefixListListInclude,
    });
    return { ...page, data: PrefixListListRowSchema.array().parse(page.data) };
  }

  static async findByIdOrThrow(id: string, tx?: Prisma.TransactionClient): Promise<PrefixListRecord> {
    this.requireAction('read');
    const record = await this.findOne({ where: { id }, include: prefixListInclude }, { tx });
    if (!record) {
      throw new NotFoundException('Prefix list not found');
    }
    return record;
  }

  static async create(input: CreatePrefixListInput): Promise<PrefixListRecord> {
    this.requireAction('create');
    const ctx = ActiveRecordRegistry.context;
    if (!ctx) {
      throw new BadRequestException('No active organization in request context');
    }
    await this.ensureNameUnique(ctx.organizationId, input.name);

    const delegate = this._unscopedDelegate();
    const created = await delegate.create({
      data: {
        name: input.name,
        description: input.description ?? undefined,
        family: input.family ?? undefined,
        organizationId: ctx.organizationId,
      },
      include: prefixListInclude,
    });
    return new this(created, 'persisted');
  }

  static async updateById(id: string, input: UpdatePrefixListInput): Promise<PrefixListRecord> {
    this.requireAction('update');
    return ActiveRecordRegistry.transaction(async (tx) => {
      await lockPrefixListRules(tx, id);
      const existing = await this.findByIdOrThrow(id, tx);

      if (input.name !== undefined) {
        await this.ensureNameUnique(existing.data.organizationId, input.name, id, tx);
      }
      if (input.family !== undefined && input.family !== existing.data.family) {
        assertRulesFitFamily(existing.data.rules, input.family);
      }

      const { organizationId: _ignoreOrgId, ...safeUpdates } = input as UpdatePrefixListInput & {
        organizationId?: unknown;
      };

      const updated = await this._unscopedDelegate(tx).update({
        where: { id, organizationId: existing.data.organizationId },
        data: { ...safeUpdates },
        include: prefixListInclude,
      });
      return new this(updated, 'persisted');
    });
  }

  static async deleteById(id: string): Promise<void> {
    this.requireAction('delete');
    const existing = await this.findByIdOrThrow(id);

    const client = ActiveRecordRegistry.client;
    const sessionCount = await client.bgpSession.count({
      where: { OR: [{ prefixListInId: id }, { prefixListOutId: id }] },
    });
    if (sessionCount > 0) {
      throw new ConflictException(
        `Cannot delete prefix list: it is in use by ${sessionCount} BGP session${sessionCount === 1 ? '' : 's'}.`,
      );
    }

    const delegate = this._unscopedDelegate();
    await delegate.delete({ where: { id, organizationId: existing.data.organizationId } });
  }

  private static async ensureNameUnique(
    organizationId: string | null,
    name: string,
    excludeId?: string,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const delegate = this._unscopedDelegate(tx);
    const existing = await delegate.findFirst({
      where: { organizationId, name, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (existing) {
      throw new ConflictException('Prefix list name must be unique per organization');
    }
  }
}

function assertRulesFitFamily(rules: z.infer<typeof PrefixListRulePersistenceSchema>[], family: string | null): void {
  for (const rule of rules) {
    const violation = prefixListRuleViolation(rule, family);
    if (violation) {
      throw new BadRequestException(`Cannot set the ${family} family: rule ${rule.sequence}: ${violation.message}`);
    }
  }
}
