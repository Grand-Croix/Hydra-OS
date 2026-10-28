import { Injectable } from '@nestjs/common';
import { GatewayListQuery } from '@repo/api-client';
import { changelogSnapshot } from '@repo/utils';
import { ContextService } from 'src/common/context/context.service';
import { IpamChangelogWriter } from '../changelog/changelog.writer';
import { CreateGatewayInput, GatewayRepository, UpdateGatewayInput } from './gateway.repository';

const RELATIONS = ['gatewayIp', 'vrf', 'prefix'];

@Injectable()
export class GatewayService {
  constructor(
    private readonly contextService: ContextService,
    private readonly repo: GatewayRepository,
    private readonly changelog: IpamChangelogWriter,
  ) {}

  private get organizationId(): string {
    return this.contextService.organizationId;
  }

  async list(query: GatewayListQuery) {
    this.contextService.requirePermission('ipam', 'read');
    return this.repo.list(query, this.organizationId);
  }

  async findById(id: string) {
    this.contextService.requirePermission('ipam', 'read');
    return this.repo.findById(id, this.organizationId);
  }

  async create(input: CreateGatewayInput) {
    this.contextService.requirePermission('ipam', 'create');
    const created = await this.repo.create(input, this.organizationId);
    await this.changelog.record('Gateway', created.id, null, changelogSnapshot(created, RELATIONS));
    return created;
  }

  async update(id: string, input: UpdateGatewayInput) {
    this.contextService.requirePermission('ipam', 'update');
    const before = await this.repo.findById(id, this.organizationId);
    const updated = await this.repo.update(id, input, this.organizationId);
    await this.changelog.record(
      'Gateway',
      id,
      changelogSnapshot(before, RELATIONS),
      changelogSnapshot(updated, RELATIONS),
    );
    return updated;
  }

  async delete(id: string) {
    this.contextService.requirePermission('ipam', 'delete');
    const before = await this.repo.findById(id, this.organizationId);
    await this.repo.delete(id, this.organizationId);
    await this.changelog.record('Gateway', id, changelogSnapshot(before, RELATIONS), null);
  }
}
