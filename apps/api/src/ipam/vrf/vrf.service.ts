import { ConflictException, Injectable, InternalServerErrorException } from '@nestjs/common';
import {
  CreateVrfRequest,
  DeleteImpact,
  IpAddress,
  IpamPrefix,
  UpdateVrfRequest,
  Vrf,
  VrfListQuery,
} from '@repo/api-client';
import { type Prisma, TagObjectType } from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import { describeReleasedSlots } from '@repo/device-domain';
import { assignableScope, TagAssignmentRepository, type TagSummaryRow } from '@repo/tags';
import { crossOrganizationRefusal, type DeleteImpactItem, describeDeleteImpact } from '@repo/utils';
import {
  CascadeDeleteAudit,
  IPAM_DELETE,
  type RemovedRecordRef,
} from 'src/common/cascade-delete/cascade-delete-audit.service';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { LoggerService } from 'src/logger/logger.service';
import { IpAddressRepository } from '../ip-address/ip-address.repository';
import { IpAddressService } from '../ip-address/ip-address.service';
import { IpRangeRepository } from '../ip-range/ip-range.repository';
import { PrefixRepository } from '../prefix/prefix.repository';
import { PrefixService } from '../prefix/prefix.service';
import type { IpamTransactionRepository } from '../shared/base-ipam.repository';
import { VlanRepository } from '../vlan/vlan.repository';
import { VrfEntity } from './vrf.entity';
import { VRF_HELD_KINDS, type VrfHeldKind, VrfRepository, type VrfWithRelations } from './vrf.repository';

@Injectable()
export class VrfService {
  constructor(
    private readonly vrfRepository: VrfRepository,
    private readonly prefixRepository: PrefixRepository,
    private readonly ipAddressRepository: IpAddressRepository,
    private readonly ipRangeRepository: IpRangeRepository,
    private readonly vlanRepository: VlanRepository,
    private readonly prefixService: PrefixService,
    private readonly ipAddressService: IpAddressService,
    private readonly cascadeAudit: CascadeDeleteAudit,
    private readonly contextService: ContextService,
    private readonly tagAssignments: TagAssignmentRepository,
    @Logger(VrfService.name) private readonly logger: LoggerService,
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

  async deleteImpact(id: string): Promise<DeleteImpact> {
    this.contextService.requirePermission('ipam', 'read');
    return {
      permission: IPAM_DELETE,
      removes: await this.heldRecords(id),
      refusal: await this.crossOrganizationRefusal(id),
    };
  }

  async archiveVrf(id: string, force = false): Promise<Vrf> {
    if (force) return this.forceArchiveVrf(id);
    this.contextService.requirePermission('ipam', 'delete');
    const before = await this.vrfRepository.restore(id);
    await this.vrfRepository.transaction(async (tx) => {
      await this.vrfRepository.lockForCascade(id, tx);
      await this.refuseCrossOrganization(id, tx.client);
      const held = describeDeleteImpact(await this.heldRecords(id, tx.client));
      if (held) {
        throw new ConflictException(`Cannot delete VRF: it still holds ${held}. Move or delete them first.`);
      }
      await this.vrfRepository.archiveInTransaction(before, tx);
    });
    return this.present(await this.vrfRepository.findWithRelations(id, true));
  }

  /** Archives the VRF with everything it holds in one transaction; the zone controller atoms are withdrawn once it commits. */
  private async forceArchiveVrf(id: string): Promise<Vrf> {
    const handles = this.cascadeAudit.requirePermissions([IPAM_DELETE]);
    const before = await this.vrfRepository.restore(id);
    await this.refuseCrossOrganization(id);
    const planned = await this.heldRecords(id);
    handles.push(
      ...this.cascadeAudit.requirePermissions(
        planned.map((item) => item.permission).filter((key) => key !== IPAM_DELETE),
      ),
    );

    const prefixes: IpamPrefix[] = [];
    const ipAddresses: IpAddress[] = [];
    const releasedDeviceIds: string[] = [];
    // Runs in key order: gateways match on live prefixes and addresses, so they go before those are archived.
    const cascade: Record<VrfHeldKind, (tx: IpamTransactionRepository) => Promise<RemovedRecordRef[]>> = {
      gateway: async (tx) =>
        (await this.vrfRepository.deleteGatewaysHeldBy(id, tx)).map((gateway) => ipamRef('Gateway', gateway.id, null)),
      prefix: async (tx) => {
        prefixes.push(...(await this.prefixRepository.archiveInVrf(id, tx)));
        return prefixes.map((prefix) => ipamRef('Prefix', prefix.id, prefix.prefix));
      },
      'ip-range': async (tx) =>
        (await this.ipRangeRepository.archiveInVrf(id, tx)).map((range) =>
          ipamRef('IpRange', range.id, `${range.start}-${range.end}`),
        ),
      'ip-address': async (tx) => {
        const ips = await this.ipAddressRepository.archiveInVrf(id, tx);
        ipAddresses.push(...ips.archived);
        releasedDeviceIds.push(...ips.releasedDeviceIds);
        return ips.archived.map((ip) => ipamRef('IpAddress', ip.id, ip.address));
      },
      vlan: async (tx) =>
        (await this.vlanRepository.archiveInVrf(id, tx)).map((vlan) => ipamRef('Vlan', vlan.id, vlan.name)),
    };

    const removed = await this.vrfRepository.transaction(async (tx) => {
      await this.vrfRepository.lockForCascade(id, tx);
      await this.refuseCrossOrganization(id, tx.client);
      const held: RemovedRecordRef[] = [];
      for (const step of Object.values(cascade)) held.push(...(await step(tx)));
      const left = describeDeleteImpact(await this.heldRecords(id, tx.client));
      if (left) throw new InternalServerErrorException(`VRF cascade left ${left} behind`);
      const vrf = await this.vrfRepository.archiveInTransaction(before, tx);
      const root: RemovedRecordRef = { table: 'Vrf', resource: 'ipam', id, label: vrf.name };
      const all = [root, ...held];
      await this.cascadeAudit.recordEvents(tx.client, all, root);
      return all;
    });
    this.cascadeAudit.supersede(handles);

    for (const prefix of prefixes) await this.prefixService.withdrawArchivedAtoms(prefix);
    for (const ip of ipAddresses) await this.ipAddressService.afterArchive(ip, []);
    const audit = this.contextService.buildAuditPayload();
    const held = describeDeleteImpact(planned);
    this.logger.log(
      `VRF ${id} force-deleted${held ? ` with ${held}` : ''} (${removed.length} records)${describeReleasedSlots(releasedDeviceIds)} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
    );
    return this.present(await this.vrfRepository.findWithRelations(id, true));
  }

  private async heldRecords(id: string, client?: Prisma.TransactionClient): Promise<DeleteImpactItem[]> {
    const counts = await this.vrfRepository.heldCounts(id, client);
    return VRF_HELD_KINDS.map((recordType) => ({
      recordType,
      count: counts[recordType],
      permission: IPAM_DELETE,
    })).filter((item) => item.count > 0);
  }

  private async crossOrganizationRefusal(id: string, client?: Prisma.TransactionClient): Promise<string | null> {
    const counts = await this.vrfRepository.heldCounts(id, client, 'foreign');
    return crossOrganizationRefusal(
      'This VRF',
      VRF_HELD_KINDS.map((recordType) => ({ recordType, count: counts[recordType] })),
    );
  }

  private async refuseCrossOrganization(id: string, client?: Prisma.TransactionClient): Promise<void> {
    const refusal = await this.crossOrganizationRefusal(id, client);
    if (refusal) throw new ConflictException(refusal);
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

function ipamRef(table: RemovedRecordRef['table'], id: string, label: string | null): RemovedRecordRef {
  return { table, resource: 'ipam', id, label };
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
