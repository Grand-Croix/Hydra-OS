import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { rawPage } from '@repo/active-record';
import {
  DetectIpRangeOverlapRequest,
  IpamPrefix,
  IpRange,
  IpRangeListQuery,
  IpRangeOverlapResult,
} from '@repo/api-client';
import {
  ADDRESS_IN_RANGE,
  isSerializationConflict,
  Prisma,
  retrySerializationConflicts,
  TagObjectType,
} from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import { taggedObjectIds } from '@repo/tags';
import { ipRangeSize } from '@repo/utils';
import { ContextService } from 'src/common/context/context.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { BaseIpamRepository, type IpamQueryExecutor } from '../shared/base-ipam.repository';
import { IpRangeOverlapRow, IpRangeReadRow, IpRangeRow } from '../shared/ipam.types';
import { IpRangeEntity, type IpRangeState } from './ip-range.entity';
import { ipRangePaginationConfig, ipRangeRelationAliases } from './ip-range.pagination';

const COLUMNS = Prisma.sql`
  r.id,
  r.start::text AS start,
  r."end"::text AS "end",
  r.status,
  r.purpose,
  r."organizationId",
  r."prefixId",
  r."vrfId",
  r."zoneId",
  r."roleId",
  r."createdAt",
  r."updatedAt",
  r."deletedAt"`;

const READ_SELECT = Prisma.sql`
  SELECT ${COLUMNS},
    p.prefix::text AS prefix,
    v.name AS "vrfName",
    z.name AS "zoneName",
    role.name AS "roleName",
    (
      SELECT count(*)::int FROM "IpAddress" ip WHERE ip."deletedAt" IS NULL AND ${ADDRESS_IN_RANGE}
    ) AS "usedCount"`;

const READ_FROM = Prisma.sql`
  FROM "IpRange" r
  LEFT JOIN "Prefix" p ON p.id = r."prefixId"
  LEFT JOIN "Vrf" v ON v.id = r."vrfId"
  LEFT JOIN "Zone" z ON z.id = r."zoneId"
  LEFT JOIN "IpamPrefixVlanRole" role ON role.id = r."roleId"`;

export type IpRangeWithoutTags = Omit<IpRange, 'tags'>;

@Injectable()
export class IpRangeRepository extends BaseIpamRepository {
  private tx: Prisma.TransactionClient | null = null;

  constructor(prisma: PrismaClient, contextService: ContextService) {
    super(prisma, contextService);
  }

  override queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]) {
    return this.tx ? this.tx.$queryRaw<T>(query, ...values) : super.queryRaw<T>(query, ...values);
  }

  override executeRaw(query: TemplateStringsArray, ...values: unknown[]) {
    return this.tx ? this.tx.$executeRaw(query, ...values) : super.executeRaw(query, ...values);
  }

  override createChangelog(args: Prisma.ChangelogCreateArgs) {
    return this.tx ? this.tx.changelog.create(args) : super.createChangelog(args);
  }

  async serializable<T>(work: (repository: IpRangeRepository) => Promise<T>): Promise<T> {
    try {
      return await retrySerializationConflicts(() =>
        this.prisma.$transaction(
          (tx) => {
            const scoped = new IpRangeRepository(this.prisma, this.contextService);
            scoped.tx = tx;
            return work(scoped);
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        ),
      );
    } catch (error) {
      if (isSerializationConflict(error)) {
        throw new ConflictException('IP range was modified concurrently; please retry');
      }
      throw error;
    }
  }

  async listIpRanges(query: IpRangeListQuery): Promise<PaginatedResult<IpRangeWithoutTags>> {
    const scope = [Prisma.sql`r."organizationId" = ${this.contextService.organizationId}`];
    if (!query.includeArchived) scope.push(Prisma.sql`r."deletedAt" IS NULL`);

    if (query.tagId?.length) {
      scope.push(Prisma.sql`r.id IN (${taggedObjectIds(TagObjectType.IP_RANGE, query.tagId)})`);
    }

    return rawPage<IpRangeReadRow, IpRangeWithoutTags>(
      this.prisma,
      { select: READ_SELECT, from: READ_FROM, alias: 'r', scope, relationAliases: ipRangeRelationAliases },
      query,
      ipRangePaginationConfig,
      (row) => this.toIpRange(row),
    );
  }

  async loadPrefix(prefixId: string): Promise<IpamPrefix> {
    return this.requirePrefix(prefixId);
  }

  async findById(id: string): Promise<IpRangeWithoutTags> {
    return this.findIpRange(id, false);
  }

  async restore(id: string): Promise<IpRangeState> {
    const rows = await this.queryRaw<IpRangeRow[]>`
      SELECT ${COLUMNS} FROM "IpRange" r
      WHERE r.id = ${id} AND r."organizationId" = ${this.contextService.organizationId} AND r."deletedAt" IS NULL
    `;
    if (rows.length === 0) {
      throw new NotFoundException('IP range not found');
    }
    return rows[0];
  }

  async ensureZone(zoneId: string | null): Promise<void> {
    if (zoneId !== null) await this.requireZone(zoneId);
  }

  async ensureRole(roleId: string | null): Promise<void> {
    if (roleId !== null) await this.requirePrefixRole(roleId);
  }

  async normalizeBounds(entity: IpRangeEntity): Promise<void> {
    if (!entity.shouldNormalizeBounds) {
      return;
    }

    const normalizedStart = await this.normalizeInet(this.requireString(entity.state.start, 'start'));
    const normalizedEnd = await this.normalizeInet(this.requireString(entity.state.end, 'end'));
    entity.applyNormalizedBounds(normalizedStart, normalizedEnd);
  }

  async ensureScope(prefix: IpamPrefix, vrfId: string | null): Promise<void> {
    await this.validateIpRangeScope(prefix, vrfId);
  }

  async ensureVersionMatch(start: string, end: string): Promise<void> {
    const rows = await this.queryRaw<Array<{ sameVersion: boolean }>>`
      SELECT family(${start}::inet) = family(${end}::inet) AS "sameVersion"
    `;
    if (rows.length === 0 || !rows[0].sameVersion) {
      throw new BadRequestException('IP range start and end must be the same IP version');
    }
  }

  async ensureBounds(prefix: IpamPrefix, start: string, end: string): Promise<void> {
    await this.validateIpRangeBounds(prefix, start, end);
  }

  async ensureNoOverlap(entity: IpRangeEntity, currentId: string | null): Promise<void> {
    if (!entity.shouldValidatePlacement) {
      return;
    }

    const overlap = await this.lookupOverlap({
      prefixId: entity.state.prefixId,
      start: entity.state.start,
      end: entity.state.end,
      vrfId: entity.state.vrfId,
      excludeRangeId: currentId,
    });
    if (overlap !== null) {
      throw new ConflictException('IP range overlaps existing range');
    }
  }

  async save(entity: IpRangeEntity): Promise<IpRangeWithoutTags> {
    if (entity.isNew) {
      const rows = await this.queryRaw<IpRangeRow[]>`
        INSERT INTO "IpRange" AS r (
          id,
          start,
          "end",
          status,
          purpose,
          "organizationId",
          "prefixId",
          "vrfId",
          "zoneId",
          "roleId",
          "createdAt",
          "updatedAt"
        )
        VALUES (
          gen_random_uuid(),
          ${entity.state.start}::inet,
          ${entity.state.end}::inet,
          ${entity.state.status}::"IpRangeStatus",
          ${entity.state.purpose},
          ${entity.state.organizationId},
          ${entity.state.prefixId},
          ${entity.state.vrfId},
          ${entity.state.zoneId},
          ${entity.state.roleId},
          now(),
          now()
        )
        RETURNING ${COLUMNS}
      `;
      const created = rows[0];
      await this.writeAudit('IpRange', created.id, null, this.toJsonObject(created));
      return this.findIpRange(created.id, true);
    }

    const before = await this.findLiveRow(entity.state.id);
    if (entity.isArchived) {
      const archived = await this.archiveRow(entity.state.id, before);
      return this.findIpRange(archived.id, true);
    }

    const rows = await this.queryRaw<IpRangeRow[]>`
      UPDATE "IpRange" r
      SET
        start = CASE WHEN ${entity.changes.start} THEN ${entity.state.start}::inet ELSE r.start END,
        "end" = CASE WHEN ${entity.changes.end} THEN ${entity.state.end}::inet ELSE r."end" END,
        status = CASE
          WHEN ${entity.changes.status}
          THEN ${entity.state.status}::"IpRangeStatus"
          ELSE r.status
        END,
        purpose = CASE
          WHEN ${entity.changes.purpose}
          THEN ${entity.state.purpose}
          ELSE r.purpose
        END,
        "vrfId" = CASE
          WHEN ${entity.changes.vrfId}
          THEN ${entity.state.vrfId}
          ELSE r."vrfId"
        END,
        "zoneId" = CASE WHEN ${entity.changes.zoneId} THEN ${entity.state.zoneId} ELSE r."zoneId" END,
        "roleId" = CASE WHEN ${entity.changes.roleId} THEN ${entity.state.roleId} ELSE r."roleId" END,
        "updatedAt" = now()
      WHERE r.id = ${entity.state.id}
        AND r."organizationId" = ${this.contextService.organizationId}
        AND r."deletedAt" IS NULL
      RETURNING ${COLUMNS}
    `;
    if (rows.length === 0) {
      throw new NotFoundException('IP range not found');
    }
    const updated = rows[0];
    await this.writeAudit('IpRange', updated.id, before, this.toJsonObject(updated));
    return this.findIpRange(updated.id, true);
  }

  /** VRF cascade: archives the org's ranges in the VRF or on its prefixes, the set `VrfRepository.heldCounts` counts as `ip-range`. */
  async archiveInVrf(vrfId: string, executor: IpamQueryExecutor): Promise<IpRangeState[]> {
    const organizationId = this.contextService.organizationId;
    const rows = await executor.queryRaw<IpRangeRow[]>`
      SELECT ${COLUMNS} FROM "IpRange" r
      WHERE r."organizationId" = ${organizationId}
        AND r."deletedAt" IS NULL
        AND (
          r."vrfId" = ${vrfId}
          OR r."prefixId" IN (SELECT p.id FROM "Prefix" p WHERE p."vrfId" = ${vrfId})
        )
    `;
    const archived: IpRangeState[] = [];
    for (const row of rows) {
      archived.push(await this.archiveRow(row.id, this.toJsonObject(row), executor));
    }
    return archived;
  }

  private async archiveRow(
    id: string,
    before: Prisma.InputJsonObject | null,
    executor: IpamQueryExecutor = this,
  ): Promise<IpRangeRow> {
    const rows = await executor.queryRaw<IpRangeRow[]>`
      UPDATE "IpRange" r
      SET "deletedAt" = now(), "updatedAt" = now()
      WHERE r.id = ${id}
        AND r."organizationId" = ${this.contextService.organizationId}
        AND r."deletedAt" IS NULL
      RETURNING ${COLUMNS}
    `;
    if (rows.length === 0) {
      throw new NotFoundException('IP range not found');
    }
    const archived = rows[0];
    await this.writeAudit('IpRange', archived.id, before, this.toJsonObject(archived), executor);
    return archived;
  }

  private async findLiveRow(id: string) {
    const [row] = await this.queryRaw<IpRangeRow[]>`
      SELECT ${COLUMNS} FROM "IpRange" r
      WHERE r.id = ${id} AND r."organizationId" = ${this.contextService.organizationId} AND r."deletedAt" IS NULL
    `;
    return row ? this.toJsonObject(row) : null;
  }

  async detectIpRangeOverlap(input: DetectIpRangeOverlapRequest): Promise<IpRangeOverlapResult> {
    const prefixId = this.requireString(input.prefixId, 'prefixId');
    const start = this.requireString(input.start, 'start');
    const end = this.requireString(input.end, 'end');
    const requestedVrfId: string | null | undefined =
      input.vrfId === undefined || input.vrfId === null ? input.vrfId : this.requireString(input.vrfId, 'vrfId');

    const prefix = await this.requirePrefix(prefixId);
    const prefixVrfId = prefix.vrfId === null ? null : this.requireString(prefix.vrfId, 'vrfId');
    const normalizedStart = await this.normalizeInet(start);
    const normalizedEnd = await this.normalizeInet(end);
    const scopedVrfId: string | null = requestedVrfId !== undefined ? requestedVrfId : prefixVrfId;
    await this.validateIpRangeScope(prefix, scopedVrfId ?? null);
    await this.validateIpRangeBounds(prefix, normalizedStart, normalizedEnd);

    const overlap = await this.lookupOverlap({
      prefixId: prefix.id,
      start: normalizedStart,
      end: normalizedEnd,
      vrfId: scopedVrfId ?? null,
      excludeRangeId: input.excludeRangeId ?? null,
    });

    if (overlap === null) {
      return {
        hasOverlap: false,
        conflictingRangeId: null,
        conflictingStart: null,
        conflictingEnd: null,
      };
    }

    return {
      hasOverlap: true,
      conflictingRangeId: overlap.id,
      conflictingStart: overlap.start,
      conflictingEnd: overlap.end,
    };
  }

  private async findIpRange(id: string, includeArchived: boolean): Promise<IpRangeWithoutTags> {
    const archived = includeArchived ? Prisma.empty : Prisma.sql`AND r."deletedAt" IS NULL`;
    const rows = await this.queryRaw<IpRangeReadRow[]>`
      ${READ_SELECT} ${READ_FROM}
      WHERE r.id = ${id} AND r."organizationId" = ${this.contextService.organizationId} ${archived}
      LIMIT 1
    `;
    if (rows.length === 0) {
      throw new NotFoundException('IP range not found');
    }
    return this.toIpRange(rows[0]);
  }

  private toIpRange(row: IpRangeReadRow): IpRangeWithoutTags {
    return {
      id: row.id,
      start: row.start,
      end: row.end,
      status: row.status,
      purpose: row.purpose,
      organizationId: row.organizationId,
      prefixId: row.prefixId,
      vrfId: row.vrfId,
      zoneId: row.zoneId,
      roleId: row.roleId,
      prefix: { id: row.prefixId, prefix: row.prefix },
      vrf: row.vrfId ? { id: row.vrfId, name: row.vrfName } : null,
      zone: row.zoneId ? { id: row.zoneId, name: row.zoneName } : null,
      role: row.roleId ? { id: row.roleId, name: row.roleName } : null,
      size: ipRangeSize(row.start, row.end),
      usedCount: row.usedCount,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      deletedAt: row.deletedAt,
    };
  }

  private async lookupOverlap(params: {
    prefixId: string;
    start: string;
    end: string;
    vrfId: string | null;
    excludeRangeId: string | null;
  }): Promise<IpRangeOverlapRow | null> {
    const clauses: Prisma.Sql[] = [
      Prisma.sql`r."organizationId" = ${this.contextService.organizationId}`,
      Prisma.sql`r."deletedAt" IS NULL`,
      Prisma.sql`r."prefixId" = ${params.prefixId}`,
      Prisma.sql`(r."vrfId" IS NOT DISTINCT FROM ${params.vrfId})`,
      Prisma.sql`NOT (${params.end}::inet < r.start OR ${params.start}::inet > r."end")`,
    ];
    if (params.excludeRangeId !== null) {
      clauses.push(Prisma.sql`r.id <> ${params.excludeRangeId}`);
    }

    const rows = await this.queryRaw<IpRangeOverlapRow[]>`
      SELECT r.id, r.start::text AS start, r."end"::text AS "end"
      FROM "IpRange" r
      WHERE ${Prisma.join(clauses, ' AND ')}
      LIMIT 1
    `;

    return rows.length === 0 ? null : rows[0];
  }

  private requireString(value: unknown, fieldName: string): string {
    if (typeof value !== 'string') {
      throw new BadRequestException(`${fieldName} must be a string`);
    }
    return value;
  }
}
