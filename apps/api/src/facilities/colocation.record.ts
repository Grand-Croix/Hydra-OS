import { ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import type { CreateColocationRequest, UpdateColocationRequest } from '@repo/api-client';
import { Prisma } from '@repo/database';
import type { PaginatedResult, PaginationQuery } from '@repo/database/pagination';
import { paginateQuery } from '@repo/database/pagination';
import { conflictOnUniqueViolation } from 'src/common/errors/unique-violation';
import { NameSummaryRowSchema, nameSummarySelect } from 'src/common/summary-select';
import { ContactRowSchema, supportContactsInclude } from 'src/common/support-contact.select';
import { z } from 'zod';
import { colocationsPaginationConfig } from './colocations.pagination';
import { lockColocationZoneWrites } from './facility-locks';

const DUPLICATE_MESSAGE = 'A colocation with this name already exists in this facility';

// `facility` is required: every finder filters by facilityId and the policy include loads it on every read and write.
const ColocationPersistenceSchema = z.object({
  id: z.string(),
  name: z.string(),
  internalName: z.string().nullable(),
  notes: z.string().nullable(),
  facilityId: z.string().nullable(),
  facility: NameSummaryRowSchema,
  _count: z.object({ contacts: z.number() }).optional(),
  contacts: z.array(ContactRowSchema).optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
  deletedAt: z.date().nullable(),
});
export type ColocationRow = z.infer<typeof ColocationPersistenceSchema>;

const facilityInclude = { facility: { select: nameSummarySelect } };

function colocationInclude() {
  return { ...facilityInclude, _count: { select: { contacts: { where: { deletedAt: null } } } } };
}

function colocationDetailInclude() {
  return { ...colocationInclude(), contacts: supportContactsInclude };
}

function pickColocationFields(input: UpdateColocationRequest) {
  return {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
  };
}

export class ColocationRecord extends createActiveRecord(ColocationPersistenceSchema, 'colocation', {
  softDeleteField: 'deletedAt',
  include: facilityInclude,
}) {
  static async listPaginatedByFacility(
    facilityId: string,
    query: PaginationQuery,
  ): Promise<PaginatedResult<ColocationRecord>> {
    const result = await paginateQuery<ColocationRow>(this._delegate(), query, colocationsPaginationConfig, {
      where: { facilityId },
      include: colocationInclude(),
    });
    return { ...result, data: result.data.map((row) => this.fromRow(row)) };
  }

  // Scoped by facility so a colocation cannot be reached through a sibling facility's URL.
  static async findInFacilityOrThrow(
    facilityId: string,
    colocationId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<ColocationRecord> {
    const record = await this.findOne(
      { where: { id: colocationId, facilityId }, include: colocationDetailInclude() },
      { tx },
    );
    if (!record) throw new NotFoundException('Colocation not found');
    return record;
  }

  static async createOne(
    facilityId: string,
    input: CreateColocationRequest,
    tx?: Prisma.TransactionClient,
  ): Promise<ColocationRecord> {
    await this.ensureNameUnique(facilityId, input.name, undefined, tx);
    const created = await conflictOnUniqueViolation(
      () =>
        this._delegate(tx).create({
          data: { facilityId, name: input.name, notes: input.notes ?? null },
          include: colocationInclude(),
        }),
      DUPLICATE_MESSAGE,
    );
    return this.fromRow(created);
  }

  static async updateInFacility(
    facilityId: string,
    colocationId: string,
    input: UpdateColocationRequest,
  ): Promise<ColocationRecord> {
    await this.findInFacilityOrThrow(facilityId, colocationId);
    if (input.name !== undefined) await this.ensureNameUnique(facilityId, input.name, colocationId);
    const updated = await conflictOnUniqueViolation(
      () =>
        this._delegate().update({
          where: { id: colocationId },
          data: pickColocationFields(input),
          include: colocationInclude(),
        }),
      DUPLICATE_MESSAGE,
    );
    return this.fromRow(updated);
  }

  static deleteGuarded(facilityId: string, colocationId: string): Promise<ColocationRecord> {
    return ActiveRecordRegistry.transaction(async (tx) => {
      await lockColocationZoneWrites(tx, colocationId);
      const record = await this.findInFacilityOrThrow(facilityId, colocationId, tx);
      // Zones are counted across all tenants on purpose: another organization's zone still blocks the delete.
      const [zones, contacts] = await Promise.all([
        tx.zone.count({ where: { colocationId, deletedAt: null } }),
        tx.contact.count({ where: { colocationId, deletedAt: null } }),
      ]);
      if (zones > 0) {
        throw new ConflictException(`Colocation still has ${String(zones)} zone(s) attached; detach them first`);
      }
      if (contacts > 0) {
        throw new ConflictException(`Colocation still has ${String(contacts)} contact(s); delete them first`);
      }
      await record.delete({ tx });
      return record;
    });
  }

  private static async ensureNameUnique(
    facilityId: string,
    name: string,
    excludeId?: string,
    tx?: Prisma.TransactionClient,
  ) {
    const duplicate = await this._delegate(tx).findFirst({
      where: {
        facilityId,
        name: { equals: name, mode: 'insensitive' },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    if (duplicate) throw new ConflictException('A colocation with this name already exists in this facility');
  }
}
