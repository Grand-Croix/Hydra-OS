import { Injectable } from '@nestjs/common';
import { CreateVrfRequest, UpdateVrfRequest, Vrf, VrfListQuery } from '@repo/api-client';
import { TagObjectType } from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import { assignableScope, TagAssignmentRepository, type TagSummaryRow } from '@repo/tags';
import { ContextService } from 'src/common/context/context.service';
import { VrfEntity } from './vrf.entity';
import { VrfRepository, type VrfWithRelations } from './vrf.repository';

@Injectable()
export class VrfService {
  constructor(
    private readonly vrfRepository: VrfRepository,
    private readonly contextService: ContextService,
    private readonly tagAssignments: TagAssignmentRepository,
  ) {}

  async findById(id: string): Promise<Vrf> {
    this.contextService.requirePermission('ipam', 'read');
    return this.present(await this.vrfRepository.findWithRelations(id));
  }

  async listVrfs({ tagId, ...query }: VrfListQuery): Promise<PaginatedResult<Vrf>> {
    this.contextService.requirePermission('ipam', 'read');
    const taggedIds = tagId?.length ? await this.tagAssignments.taggedIds(TagObjectType.VRF, tagId) : undefined;
    const page = await this.vrfRepository.listVrfs(query, taggedIds);
    const tags = await this.tagsFor(page.data.map((vrf) => vrf.id));
    return { ...page, data: page.data.map((vrf) => toVrf(vrf, tags.get(vrf.id) ?? [])) };
  }

  async createVrf(input: CreateVrfRequest): Promise<Vrf> {
    this.contextService.requirePermission('ipam', 'create');
    const entity = VrfEntity.create(input, this.contextService.organizationId);
    await this.vrfRepository.ensureValidRd(entity);
    await this.vrfRepository.ensureZone(entity);
    await this.vrfRepository.ensureNoConflict(entity, null);
    const created = await this.vrfRepository.save(entity, null);
    return this.present(await this.vrfRepository.findWithRelations(created.id));
  }

  async updateVrf(id: string, input: UpdateVrfRequest): Promise<Vrf> {
    this.contextService.requirePermission('ipam', 'update');
    const before = await this.vrfRepository.restore(id);
    const entity = VrfEntity.restore(before);
    entity.applyUpdate(input);
    await this.vrfRepository.ensureValidRd(entity);
    await this.vrfRepository.ensureZone(entity);
    await this.vrfRepository.ensureNoConflict(entity, id);
    await this.vrfRepository.save(entity, before);
    return this.present(await this.vrfRepository.findWithRelations(id));
  }

  async archiveVrf(id: string): Promise<Vrf> {
    this.contextService.requirePermission('ipam', 'delete');
    const before = await this.vrfRepository.restore(id);
    const entity = VrfEntity.restore(before);
    entity.archive();
    await this.vrfRepository.save(entity, before);
    return this.present(await this.vrfRepository.findWithRelations(id, true));
  }

  private tagsFor(ids: string[]) {
    return this.tagAssignments.tagsByObject(
      TagObjectType.VRF,
      ids,
      assignableScope(this.contextService.organizationId),
    );
  }

  private async present(vrf: VrfWithRelations): Promise<Vrf> {
    const tags = await this.tagsFor([vrf.id]);
    return toVrf(vrf, tags.get(vrf.id) ?? []);
  }
}

function toVrf({ _count, ...vrf }: VrfWithRelations, tags: TagSummaryRow[]): Vrf {
  return {
    ...vrf,
    prefixCount: _count.prefixes,
    vlanCount: _count.vlans,
    ipAddressCount: _count.ips,
    ipRangeCount: _count.ipRanges,
    tags,
  };
}
