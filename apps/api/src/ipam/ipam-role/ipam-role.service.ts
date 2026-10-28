import { Injectable } from '@nestjs/common';
import type { IpamPrefixVlanRole } from '@repo/api-client';
import type { PaginationQuery } from '@repo/database/pagination';
import { changelogSnapshot } from '@repo/utils';
import { ContextService } from 'src/common/context/context.service';
import { IpamChangelogWriter } from '../changelog/changelog.writer';
import {
  CreateIpamRoleInput,
  IpamRoleRepository,
  type IpamRoleWithCounts,
  UpdateIpamRoleInput,
} from './ipam-role.repository';

function toResponse({ _count, ...role }: IpamRoleWithCounts): IpamPrefixVlanRole {
  return { ...role, prefixCount: _count.prefixes, ipRangeCount: _count.ipRanges };
}

@Injectable()
export class IpamRoleService {
  constructor(
    private readonly repo: IpamRoleRepository,
    private readonly contextService: ContextService,
    private readonly changelog: IpamChangelogWriter,
  ) {}

  async list(query: PaginationQuery) {
    this.contextService.requirePermission('ipam', 'read');
    const page = await this.repo.listPage(query, this.contextService.organizationId);
    return { ...page, data: page.data.map(toResponse) };
  }

  async findById(id: string) {
    this.contextService.requirePermission('ipam', 'read');
    return toResponse(await this.repo.findById(id, this.contextService.organizationId));
  }

  async create(input: CreateIpamRoleInput) {
    this.contextService.requirePermission('ipam', 'create');
    const created = await this.repo.create(input);
    await this.changelog.record('IpamPrefixVlanRole', created.id, null, changelogSnapshot(created));
    return toResponse({ ...created, _count: { prefixes: 0, ipRanges: 0 } });
  }

  async update(id: string, input: UpdateIpamRoleInput) {
    this.contextService.requirePermission('ipam', 'update');
    const before = await this.repo.findById(id, this.contextService.organizationId);
    const updated = await this.repo.update(id, input);
    await this.changelog.record('IpamPrefixVlanRole', id, changelogSnapshot(before), changelogSnapshot(updated));
    return toResponse({ ...updated, _count: before._count });
  }

  async delete(id: string) {
    this.contextService.requirePermission('ipam', 'delete');
    const before = await this.repo.findById(id, this.contextService.organizationId);
    await this.repo.delete(id);
    await this.changelog.record('IpamPrefixVlanRole', id, changelogSnapshot(before), null);
  }
}
