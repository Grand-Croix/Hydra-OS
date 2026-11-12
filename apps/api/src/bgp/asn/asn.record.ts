import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import { type PaginatedResult, type PaginationQuery, paginateQuery } from '@repo/database/pagination';
import { NameSummaryRowSchema, nameSummarySelect } from 'src/common/summary-select';
import { z } from 'zod';
import { asnPaginationConfig } from './asn.pagination';

const asnInclude = { organization: { select: nameSummarySelect } } as const;

export const AsnPersistenceSchema = z.object({
  id: z.string(),
  asn: z.coerce.number(),
  description: z.string().nullable(),
  organizationId: z.string().nullable(),
  organization: NameSummaryRowSchema.nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

// The app shows ASNs as `AS65000` and 4-byte ones also in asdot (`64086.60910`); either must hit the numeric match.
function asnSearchTerm(search: string | undefined): string | undefined {
  const match = search === undefined ? null : /^(?:as\s*)?(\d+)(?:\.(\d+))?$/i.exec(search.trim());
  if (!match) return search;
  const [, high = '', low] = match;
  if (low === undefined) return high;
  const [highPart, lowPart] = [Number(high), Number(low)];
  return highPart <= 0xffff && lowPart <= 0xffff ? String(highPart * 0x10000 + lowPart) : search;
}

export interface CreateAsnInput {
  asn?: number;
  description?: string | null;
}

export interface UpdateAsnInput {
  asn?: number;
  description?: string | null;
}

export class AsnRecord extends createActiveRecord(AsnPersistenceSchema, 'asn', {
  tenantField: 'organizationId',
  actions: { read: 'network:read', create: 'network:create', update: 'network:update', delete: 'network:delete' },
}) {
  static async listPaginated(query: PaginationQuery): Promise<PaginatedResult<AsnRecord>> {
    this.requireAction('read');
    const result = await paginateQuery<z.infer<typeof AsnPersistenceSchema>>(
      this._delegate(),
      { ...query, search: asnSearchTerm(query.search) },
      asnPaginationConfig,
      { include: asnInclude },
    );
    return { ...result, data: result.data.map((row) => this.fromRow(row)) };
  }

  static async findByIdOrThrow(id: string): Promise<AsnRecord> {
    this.requireAction('read');
    const record = await this.findOne({ where: { id }, include: asnInclude });
    if (!record) {
      throw new NotFoundException('ASN not found');
    }
    return record;
  }

  static async create(input: CreateAsnInput): Promise<AsnRecord> {
    this.requireAction('create');
    const ctx = ActiveRecordRegistry.context;
    if (!ctx) {
      throw new BadRequestException('No active organization in request context');
    }

    const delegate = this._unscopedDelegate();
    const created = await delegate.create({
      data: {
        asn: input.asn,
        description: input.description ?? undefined,
        organizationId: ctx.organizationId,
      },
      include: asnInclude,
    });
    return new this(created, 'persisted');
  }

  static async updateById(id: string, input: UpdateAsnInput): Promise<AsnRecord> {
    this.requireAction('update');
    const existing = await this.findByIdOrThrow(id);
    const delegate = this._unscopedDelegate();
    const updated = await delegate.update({
      where: { id, organizationId: existing.data.organizationId },
      data: { ...input },
      include: asnInclude,
    });
    return new this(updated, 'persisted');
  }

  static async deleteById(id: string): Promise<void> {
    this.requireAction('delete');
    const existing = await this.findByIdOrThrow(id);
    await assertNoSessionsReferenceAsn(id);

    const delegate = this._unscopedDelegate();
    await delegate.delete({ where: { id, organizationId: existing.data.organizationId } });
  }
}

export async function assertNoSessionsReferenceAsn(asnId: string): Promise<void> {
  const client = ActiveRecordRegistry.client;
  const sessionCount = await client.bgpSession.count({
    where: { OR: [{ localAsnId: asnId }, { remoteAsnId: asnId }] },
  });
  if (sessionCount > 0) {
    throw new ConflictException(
      `Cannot delete ASN: it is in use by ${sessionCount} BGP session${sessionCount === 1 ? '' : 's'}.`,
    );
  }
}
