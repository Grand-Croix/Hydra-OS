import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { VrfListQuery } from '@repo/api-client';
import { Prisma } from '@repo/database';
import { type PaginatedResult, paginateQuery } from '@repo/database/pagination';
import { ContextService } from 'src/common/context/context.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { BaseIpamRepository } from '../shared/base-ipam.repository';
import { VrfState } from '../shared/ipam.types';
import { VrfEntity } from './vrf.entity';
import { vrfPaginationConfig } from './vrf.pagination';

const active = { where: { deletedAt: null } };

const VRF_RELATIONS = {
  organization: { select: { id: true, name: true } },
  zone: { select: { id: true, name: true } },
  _count: { select: { prefixes: active, vlans: active, ips: active, ipRanges: active } },
} satisfies Prisma.VrfInclude;

export type VrfWithRelations = Prisma.VrfGetPayload<{ include: typeof VRF_RELATIONS }>;

@Injectable()
export class VrfRepository extends BaseIpamRepository {
  constructor(prisma: PrismaClient, contextService: ContextService) {
    super(prisma, contextService);
  }

  async listVrfs(query: VrfListQuery, taggedIds?: string[]): Promise<PaginatedResult<VrfWithRelations>> {
    const where: Prisma.VrfWhereInput = {
      organizationId: this.contextService.organizationId,
      deletedAt: query.includeArchived ? undefined : null,
      ...(taggedIds ? { id: { in: taggedIds } } : {}),
    };
    return paginateQuery<VrfWithRelations>(this.prisma.vrf, query, vrfPaginationConfig, {
      where,
      include: VRF_RELATIONS,
    });
  }

  async restore(id: string): Promise<VrfState> {
    return this.requireVrf(id);
  }

  /** `archived` reads the row a delete just tombstoned. */
  async findWithRelations(id: string, archived = false): Promise<VrfWithRelations> {
    const vrf = await this.prisma.vrf.findFirst({
      where: { id, organizationId: this.contextService.organizationId, ...(archived ? {} : { deletedAt: null }) },
      include: VRF_RELATIONS,
    });
    if (!vrf) throw new NotFoundException('VRF not found');
    return vrf;
  }

  async ensureZone(entity: VrfEntity): Promise<void> {
    const { zoneId } = entity.state;
    if (zoneId !== null && (entity.isNew || entity.changes.zoneId)) await this.requireZone(zoneId);
  }

  async ensureValidRd(entity: VrfEntity): Promise<void> {
    if (!entity.shouldValidateRd) {
      return;
    }

    this.validateRd(entity.state.rd);
  }

  async ensureNoConflict(entity: VrfEntity, currentId: string | null): Promise<void> {
    if (!entity.shouldCheckUniqueness) {
      return;
    }
    const uniquenessProbe = entity.uniquenessProbe;
    const currentIdFilter = currentId === null ? Prisma.empty : Prisma.sql`AND v.id <> ${currentId}`;
    const uniquenessPredicates: Prisma.Sql[] = [];

    if (uniquenessProbe.name !== null) {
      uniquenessPredicates.push(Prisma.sql`lower(v.name) = lower(${uniquenessProbe.name})`);
    }
    if (uniquenessProbe.rd !== null) {
      uniquenessPredicates.push(Prisma.sql`v.rd = ${uniquenessProbe.rd}`);
    }
    if (uniquenessPredicates.length === 0) {
      return;
    }

    const conflict = await this.queryRaw<Array<{ id: string }>>`
      SELECT v.id
      FROM "Vrf" v
      WHERE v."organizationId" = ${entity.state.organizationId}
        AND v."deletedAt" IS NULL
        ${currentIdFilter}
        AND (${Prisma.join(uniquenessPredicates, ' OR ')})
      LIMIT 1
    `;
    if (conflict.length > 0) {
      throw new ConflictException('VRF name or RD already exists in this organization');
    }
  }

  async save(entity: VrfEntity, before: VrfState | null): Promise<VrfState> {
    if (entity.isNew) {
      const created = await this.vrfCreate({
        data: {
          organizationId: entity.state.organizationId,
          name: entity.state.name,
          rd: entity.state.rd,
          description: entity.state.description,
          zoneId: entity.state.zoneId,
        },
      });
      await this.writeAudit('Vrf', created.id, null, this.toJsonObject(created));
      return created;
    }

    if (entity.isArchived) {
      const archived = await this.vrfUpdate({
        where: { id: entity.state.id },
        data: { deletedAt: new Date() },
      });
      await this.writeAudit('Vrf', archived.id, this.toJsonObject(before), this.toJsonObject(archived));
      return archived;
    }

    const updated = await this.vrfUpdate({
      where: { id: entity.state.id },
      data: {
        ...(entity.changes.name ? { name: entity.state.name } : {}),
        ...(entity.changes.rd ? { rd: entity.state.rd } : {}),
        ...(entity.changes.description ? { description: entity.state.description } : {}),
        ...(entity.changes.zoneId ? { zoneId: entity.state.zoneId } : {}),
      },
    });
    await this.writeAudit('Vrf', updated.id, this.toJsonObject(before), this.toJsonObject(updated));
    return updated;
  }
}
