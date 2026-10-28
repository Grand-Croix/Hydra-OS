import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { rawPage } from '@repo/active-record';
import { VLAN_VID_MAX, VLAN_VID_MIN, VlanListQuery } from '@repo/api-client';
import { Prisma, TagObjectType } from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import { taggedObjectIds } from '@repo/tags';
import { ContextService } from 'src/common/context/context.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { BaseIpamRepository, type IpamQueryExecutor } from '../shared/base-ipam.repository';
import { VlanRow, VlanState } from '../shared/ipam.types';
import { customerReadWhere } from '../vlan-group/vlan-group.repository';
import { VlanEntity } from './vlan.entity';
import { vlanPaginationConfig, vlanRelationAliases } from './vlan.pagination';

@Injectable()
export class VlanRepository extends BaseIpamRepository {
  constructor(prisma: PrismaClient, contextService: ContextService) {
    super(prisma, contextService);
  }

  async listVlans(query: VlanListQuery): Promise<PaginatedResult<VlanState>> {
    const scope = [Prisma.sql`v."organizationId" = ${this.contextService.organizationId}`];
    if (!query.includeArchived) scope.push(Prisma.sql`v."deletedAt" IS NULL`);
    if (query.tagId?.length) scope.push(Prisma.sql`v.id IN (${taggedObjectIds(TagObjectType.VLAN, query.tagId)})`);

    return rawPage<VlanRow, VlanState>(
      this.prisma,
      {
        select: Prisma.sql`
          SELECT
            v.id,
            v.name,
            v.vid,
            v.description,
            v.status,
            v.role,
            v."organizationId",
            v."vrfId",
            v."zoneId",
            v."vlanGroupId",
            v."createdAt",
            v."updatedAt",
            v."deletedAt"`,
        from: Prisma.sql`
          FROM "Vlan" v
          LEFT JOIN "Zone" z ON z.id = v."zoneId"
          LEFT JOIN "VlanGroup" g ON g.id = v."vlanGroupId"
          LEFT JOIN "Vrf" f ON f.id = v."vrfId"`,
        alias: 'v',
        scope,
        relationAliases: vlanRelationAliases,
      },
      query,
      vlanPaginationConfig,
      (row) => this.toVlan(row),
    );
  }

  async restore(id: string): Promise<VlanState> {
    return this.requireVlan(id);
  }

  async createWithConflictGuard(entity: VlanEntity): Promise<VlanState> {
    try {
      return await this.transaction(async (tx) => {
        await this.lockIpamScope(tx, 'vlan', entity.state.organizationId, entity.state.vrfId);
        await this.ensureNoConflict(entity, null, tx);
        return this.save(entity, null, tx);
      });
    } catch (error) {
      this.throwConflictOnConstraintError(error, 'VLAN with this VID or name already exists in this scope');
    }
  }

  async updateWithConflictGuard(entity: VlanEntity, before: VlanState): Promise<VlanState> {
    try {
      return await this.transaction(async (tx) => {
        await this.lockIpamScope(tx, 'vlan', entity.state.organizationId, entity.state.vrfId);
        await this.ensureNoConflict(entity, entity.state.id, tx);
        return this.save(entity, before, tx);
      });
    } catch (error) {
      this.throwConflictOnConstraintError(error, 'VLAN with this VID or name already exists in this scope');
    }
  }

  async save(entity: VlanEntity, before: VlanState | null, executor: IpamQueryExecutor = this): Promise<VlanState> {
    if (entity.isNew) {
      const rows = await executor.queryRaw<VlanRow[]>`
        INSERT INTO "Vlan" (
          id,
          name,
          vid,
          description,
          status,
          role,
          "organizationId",
          "vrfId",
          "zoneId",
          "vlanGroupId",
          "createdAt",
          "updatedAt"
        )
        VALUES (
          gen_random_uuid(),
          ${entity.state.name},
          ${entity.state.vid},
          ${entity.state.description},
          ${entity.state.status}::"VlanStatus",
          ${entity.state.role}::"IpamRole",
          ${entity.state.organizationId},
          ${entity.state.vrfId},
          ${entity.state.zoneId},
          ${entity.state.vlanGroupId},
          now(),
          now()
        )
        RETURNING
          id,
          name,
          vid,
          description,
          status,
          role,
          "organizationId",
          "vrfId",
          "zoneId",
          "vlanGroupId",
          "createdAt",
          "updatedAt",
          "deletedAt"
      `;
      const created = rows[0];
      await this.writeAudit('Vlan', created.id, null, this.toJsonObject(created), executor);
      return this.toVlan(created);
    }

    if (entity.isArchived) {
      const rows = await executor.queryRaw<VlanRow[]>`
        UPDATE "Vlan" v
        SET "deletedAt" = now(), "updatedAt" = now()
        WHERE v.id = ${entity.state.id}
          AND v."organizationId" = ${this.contextService.organizationId}
          AND v."deletedAt" IS NULL
        RETURNING
          id,
          name,
          vid,
          description,
          status,
          role,
          "organizationId",
          "vrfId",
          "zoneId",
          "vlanGroupId",
          "createdAt",
          "updatedAt",
          "deletedAt"
      `;
      if (rows.length === 0) {
        throw new NotFoundException('VLAN not found');
      }
      const archived = rows[0];
      await this.writeAudit('Vlan', archived.id, this.toJsonObject(before), this.toJsonObject(archived), executor);
      return this.toVlan(archived);
    }

    const rows = await executor.queryRaw<VlanRow[]>`
      UPDATE "Vlan" v
      SET
        name = CASE WHEN ${entity.changes.name} THEN ${entity.state.name} ELSE v.name END,
        vid = CASE WHEN ${entity.changes.vid} THEN ${entity.state.vid} ELSE v.vid END,
        description = CASE
          WHEN ${entity.changes.description}
          THEN ${entity.state.description}
          ELSE v.description
        END,
        status = CASE
          WHEN ${entity.changes.status}
          THEN ${entity.state.status}::"VlanStatus"
          ELSE v.status
        END,
        "vrfId" = CASE
          WHEN ${entity.changes.vrfId}
          THEN ${entity.state.vrfId}
          ELSE v."vrfId"
        END,
        "zoneId" = CASE
          WHEN ${entity.changes.zoneId}
          THEN ${entity.state.zoneId}
          ELSE v."zoneId"
        END,
        "vlanGroupId" = CASE
          WHEN ${entity.changes.vlanGroupId}
          THEN ${entity.state.vlanGroupId}
          ELSE v."vlanGroupId"
        END,
        role = CASE
          WHEN ${entity.changes.role}
          THEN ${entity.state.role}::"IpamRole"
          ELSE v.role
        END,
        "updatedAt" = now()
      WHERE v.id = ${entity.state.id}
        AND v."organizationId" = ${this.contextService.organizationId}
        AND v."deletedAt" IS NULL
      RETURNING
        id,
        name,
        vid,
        description,
        status,
        role,
        "organizationId",
        "vrfId",
        "zoneId",
        "vlanGroupId",
        "createdAt",
        "updatedAt",
        "deletedAt"
    `;
    if (rows.length === 0) {
      throw new NotFoundException('VLAN not found');
    }
    const updated = rows[0];
    await this.writeAudit('Vlan', updated.id, this.toJsonObject(before), this.toJsonObject(updated), executor);
    return this.toVlan(updated);
  }

  ensureValidVid(vid: number): void {
    if (vid < VLAN_VID_MIN || vid > VLAN_VID_MAX) {
      throw new BadRequestException(`VLAN ID must be between ${VLAN_VID_MIN} and ${VLAN_VID_MAX} (got ${vid})`);
    }
  }

  async ensureReferences(entity: VlanEntity): Promise<void> {
    const { vrfId, zoneId, vlanGroupId } = entity.state;
    if (vrfId !== null && (entity.isNew || entity.changes.vrfId)) await this.requireVrf(vrfId);
    if (zoneId !== null && (entity.isNew || entity.changes.zoneId)) await this.requireZone(zoneId);
    if (vlanGroupId !== null && (entity.isNew || entity.changes.vlanGroupId)) await this.requireVlanGroup(vlanGroupId);
  }

  private async requireVlanGroup(id: string): Promise<void> {
    const group = await this.prisma.vlanGroup.findFirst({
      where: { id, ...customerReadWhere(this.contextService.organizationId) },
      select: { id: true },
    });
    if (!group) {
      throw new NotFoundException('VLAN group not found');
    }
  }

  async relationsFor(ids: string[]) {
    const rows = await this.prisma.vlan.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        vrf: { select: { id: true, name: true } },
        zone: { select: { id: true, name: true } },
        vlanGroup: { select: { id: true, name: true } },
        _count: { select: { prefixes: { where: { deletedAt: null } } } },
      },
    });
    return new Map(rows.map((row) => [row.id, row]));
  }

  async ensureNoConflict(
    entity: VlanEntity,
    currentId: string | null,
    executor: IpamQueryExecutor = this,
  ): Promise<void> {
    if (!entity.shouldCheckUniqueness) {
      return;
    }
    const uniquenessProbe = entity.uniquenessProbe;
    const currentIdFilter = currentId === null ? Prisma.empty : Prisma.sql`AND v.id <> ${currentId}`;
    const uniquenessPredicates: Prisma.Sql[] = [];

    if (uniquenessProbe.vid !== null) {
      uniquenessPredicates.push(Prisma.sql`v.vid = ${uniquenessProbe.vid}`);
    }
    if (uniquenessProbe.name !== null) {
      uniquenessPredicates.push(Prisma.sql`lower(v.name) = lower(${uniquenessProbe.name})`);
    }
    if (uniquenessPredicates.length === 0) {
      return;
    }

    const conflict = await executor.queryRaw<Array<{ id: string }>>`
      SELECT v.id
      FROM "Vlan" v
      WHERE v."organizationId" = ${entity.state.organizationId}
        AND v."deletedAt" IS NULL
        ${currentIdFilter}
        AND (v."vrfId" IS NOT DISTINCT FROM ${entity.state.vrfId})
        AND (${Prisma.join(uniquenessPredicates, ' OR ')})
      LIMIT 1
    `;
    if (conflict.length > 0) {
      throw new ConflictException('VLAN with this VID or name already exists in this scope');
    }
  }
}
