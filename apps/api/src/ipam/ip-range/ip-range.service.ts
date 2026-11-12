import { Injectable } from '@nestjs/common';
import {
  CreateIpRangeRequest,
  DetectIpRangeOverlapRequest,
  IpRange,
  IpRangeListQuery,
  IpRangeOverlapResult,
  UpdateIpRangeRequest,
} from '@repo/api-client';
import { TagObjectType } from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import { TagAssignmentRepository, withTags } from '@repo/tags';
import { DhcpConfigPublisherService } from 'src/brokkr-bridge/dhcp/dhcp-config-publisher.service';
import { ContextService } from 'src/common/context/context.service';
import { IpRangeEntity } from './ip-range.entity';
import { IpRangeRepository } from './ip-range.repository';

@Injectable()
export class IpRangeService {
  constructor(
    private readonly iprangeRepository: IpRangeRepository,
    private readonly contextService: ContextService,
    private readonly dhcpPublisher: DhcpConfigPublisherService,
    private readonly tagAssignments: TagAssignmentRepository,
  ) {}

  async findById(id: string): Promise<IpRange> {
    this.contextService.requirePermission('ipam', 'read');
    const [range] = await withTags(this.tagAssignments, TagObjectType.IP_RANGE, [
      await this.iprangeRepository.findById(id),
    ]);
    return range;
  }

  async listIpRanges(query: IpRangeListQuery): Promise<PaginatedResult<IpRange>> {
    this.contextService.requirePermission('ipam', 'read');
    const page = await this.iprangeRepository.listIpRanges(query);
    return { ...page, data: await withTags(this.tagAssignments, TagObjectType.IP_RANGE, page.data) };
  }

  async createIpRange(input: CreateIpRangeRequest): Promise<IpRange> {
    this.contextService.requirePermission('ipam', 'create');
    const created = await this.iprangeRepository.serializable(async (repository) => {
      const prefix = await repository.loadPrefix(input.prefixId);
      const scopedVrfId = input.vrfId !== undefined ? input.vrfId : prefix.vrfId;
      const scopedZoneId = input.zoneId !== undefined ? input.zoneId : prefix.zoneId;
      const entity = IpRangeEntity.create(
        input,
        this.contextService.organizationId,
        scopedVrfId ?? null,
        scopedZoneId ?? null,
      );
      await Promise.all([repository.ensureZone(entity.state.zoneId), repository.ensureRole(entity.state.roleId)]);
      await repository.normalizeBounds(entity);
      await repository.ensureVersionMatch(entity.state.start, entity.state.end);
      await repository.ensureScope(prefix, entity.state.vrfId);
      await repository.ensureBounds(prefix, entity.state.start, entity.state.end);
      await repository.ensureNoOverlap(entity, null);
      return repository.save(entity);
    });
    // A pool is a DHCP atom input — republish the owning prefix eagerly (cron is the backstop).
    await this.dhcpPublisher.republishPrefixes([created.prefixId]);
    return { ...created, tags: [] };
  }

  async updateIpRange(id: string, input: UpdateIpRangeRequest): Promise<IpRange> {
    this.contextService.requirePermission('ipam', 'update');
    const updated = await this.iprangeRepository.serializable(async (repository) => {
      const before = await repository.restore(id);
      const entity = IpRangeEntity.restore(before);
      entity.applyUpdate(input);
      await Promise.all([
        entity.changes.zoneId && repository.ensureZone(entity.state.zoneId),
        entity.changes.roleId && repository.ensureRole(entity.state.roleId),
      ]);

      if (entity.shouldValidatePlacement) {
        const prefix = await repository.loadPrefix(entity.state.prefixId);
        if (entity.shouldNormalizeBounds) {
          await repository.normalizeBounds(entity);
        }
        await repository.ensureVersionMatch(entity.state.start, entity.state.end);
        await repository.ensureScope(prefix, entity.state.vrfId);
        await repository.ensureBounds(prefix, entity.state.start, entity.state.end);
        await repository.ensureNoOverlap(entity, id);
      }

      return repository.save(entity);
    });
    // An update never moves a range between prefixes, so before/after share one prefix — republish it once.
    await this.dhcpPublisher.republishPrefixes([updated.prefixId]);
    const [range] = await withTags(this.tagAssignments, TagObjectType.IP_RANGE, [updated]);
    return range;
  }

  async archiveIpRange(id: string): Promise<IpRange> {
    this.contextService.requirePermission('ipam', 'delete');
    const before = await this.iprangeRepository.restore(id);
    const entity = IpRangeEntity.restore(before);
    entity.archive();
    const archived = await this.iprangeRepository.save(entity);
    await this.dhcpPublisher.republishPrefixes([archived.prefixId]);
    const [range] = await withTags(this.tagAssignments, TagObjectType.IP_RANGE, [archived]);
    return range;
  }

  async detectIpRangeOverlap(input: DetectIpRangeOverlapRequest): Promise<IpRangeOverlapResult> {
    return this.iprangeRepository.detectIpRangeOverlap(input);
  }
}
