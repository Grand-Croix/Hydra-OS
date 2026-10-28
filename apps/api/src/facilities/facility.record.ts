import { ConflictException, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry, createActiveRecord } from '@repo/active-record';
import type { CreateFacilityRequest, UpdateFacilityRequest } from '@repo/api-client';
import { Prisma } from '@repo/database';
import type { PaginatedResult, PaginationQuery } from '@repo/database/pagination';
import { paginateQuery } from '@repo/database/pagination';
import { conflictOnUniqueViolation } from 'src/common/errors/unique-violation';
import { ContactRowSchema, supportContactsInclude } from 'src/common/support-contact.select';
import { z } from 'zod';
import { facilitiesPaginationConfig } from './facilities.pagination';
import { lockFacilityChildWrites } from './facility-locks';

const DUPLICATE_MESSAGE = 'A facility with this name already exists';

const FacilityPersistenceSchema = z.object({
  id: z.string(),
  name: z.string(),
  internalName: z.string().nullable(),
  operator: z.string().nullable(),
  website: z.string().nullable(),
  notes: z.string().nullable(),
  _count: z.object({ colocations: z.number(), contacts: z.number() }).optional(),
  contacts: z.array(ContactRowSchema).optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
  deletedAt: z.date().nullable(),
});
export type FacilityRow = z.infer<typeof FacilityPersistenceSchema>;

const live = { where: { deletedAt: null } } as const;

function facilityInclude() {
  return { _count: { select: { colocations: live, contacts: live } } };
}

function facilityDetailInclude() {
  return { ...facilityInclude(), contacts: supportContactsInclude };
}

function pickFacilityFields(input: UpdateFacilityRequest) {
  return {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.operator !== undefined ? { operator: input.operator } : {}),
    ...(input.website !== undefined ? { website: input.website } : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
  };
}

export class FacilityRecord extends createActiveRecord(FacilityPersistenceSchema, 'facility', {
  softDeleteField: 'deletedAt',
}) {
  static async listPaginated(query: PaginationQuery): Promise<PaginatedResult<FacilityRecord>> {
    const result = await paginateQuery<FacilityRow>(this._delegate(), query, facilitiesPaginationConfig, {
      include: facilityInclude(),
    });
    return { ...result, data: result.data.map((row) => this.fromRow(row)) };
  }

  static async findByIdOrThrow(id: string, tx?: Prisma.TransactionClient): Promise<FacilityRecord> {
    const record = await this.findOne({ where: { id }, include: facilityDetailInclude() }, { tx });
    if (!record) throw new NotFoundException('Facility not found');
    return record;
  }

  static async createOne(input: CreateFacilityRequest): Promise<FacilityRecord> {
    await this.ensureNameUnique(input.name);
    const created = await conflictOnUniqueViolation(
      () =>
        this._delegate().create({
          data: {
            name: input.name,
            operator: input.operator ?? null,
            website: input.website ?? null,
            notes: input.notes ?? null,
          },
          include: facilityInclude(),
        }),
      DUPLICATE_MESSAGE,
    );
    return this.fromRow(created);
  }

  static async updateById(id: string, input: UpdateFacilityRequest): Promise<FacilityRecord> {
    await this.findByIdOrThrow(id);
    if (input.name !== undefined) await this.ensureNameUnique(input.name, id);
    const updated = await conflictOnUniqueViolation(
      () => this._delegate().update({ where: { id }, data: pickFacilityFields(input), include: facilityInclude() }),
      DUPLICATE_MESSAGE,
    );
    return this.fromRow(updated);
  }

  static deleteGuarded(id: string): Promise<FacilityRecord> {
    return ActiveRecordRegistry.transaction(async (tx) => {
      await lockFacilityChildWrites(tx, id);
      const record = await this.findByIdOrThrow(id, tx);
      const [colocations, contacts] = await Promise.all([
        tx.colocation.count({ where: { facilityId: id, deletedAt: null } }),
        tx.contact.count({ where: { facilityId: id, deletedAt: null } }),
      ]);
      if (colocations > 0) {
        throw new ConflictException(
          `Facility still has ${String(colocations)} colocation(s); delete or move them first`,
        );
      }
      if (contacts > 0) {
        throw new ConflictException(`Facility still has ${String(contacts)} contact(s); delete them first`);
      }
      await record.delete({ tx });
      return record;
    });
  }

  private static async ensureNameUnique(name: string, excludeId?: string) {
    const duplicate = await this._delegate().findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    if (duplicate) throw new ConflictException('A facility with this name already exists');
  }
}
