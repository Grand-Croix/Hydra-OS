import { BadRequestException, Injectable } from '@nestjs/common';
import {
  CreateIpAddressRequest,
  IpAddress,
  IpAddressDetail,
  IpAddressListQuery,
  IpAddressRead,
  UpdateIpAddressRequest,
} from '@repo/api-client';
import { TagObjectType } from '@repo/database';
import type { PaginatedResult } from '@repo/database/pagination';
import { describeReleasedSlots } from '@repo/device-domain';
import { DeviceTelemetrySync } from '@repo/lifecycle';
import { TagAssignmentRepository, withTags } from '@repo/tags';
import { DhcpConfigPublisherService } from 'src/brokkr-bridge/dhcp/dhcp-config-publisher.service';
import { NetplanLiveInvalidatorService } from 'src/brokkr-bridge/netplan/netplan-live-invalidator.service';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { LoggerService } from 'src/logger/logger.service';
import { IpAddressEntity } from './ip-address.entity';
import { IpAddressRepository } from './ip-address.repository';

@Injectable()
export class IpAddressService {
  constructor(
    private readonly ipaddressRepository: IpAddressRepository,
    private readonly contextService: ContextService,
    private readonly dhcpPublisher: DhcpConfigPublisherService,
    private readonly netplanLive: NetplanLiveInvalidatorService,
    private readonly tagAssignments: TagAssignmentRepository,
    private readonly deviceTelemetrySync: DeviceTelemetrySync,
    @Logger(IpAddressService.name) private readonly logger: LoggerService,
  ) {}

  async findById(id: string): Promise<IpAddressDetail> {
    this.contextService.requirePermission('ipam', 'read');
    const read = await this.ipaddressRepository.findReadById(id);
    const [[tagged], references] = await Promise.all([
      withTags(this.tagAssignments, TagObjectType.IP_ADDRESS, [read]),
      this.ipaddressRepository.findReferences(read),
    ]);
    return { ...tagged, ...references };
  }

  async listIpAddresses(query: IpAddressListQuery): Promise<PaginatedResult<IpAddressRead>> {
    this.contextService.requirePermission('ipam', 'read');
    const page = await this.ipaddressRepository.listIpAddresses(query);
    return { ...page, data: await withTags(this.tagAssignments, TagObjectType.IP_ADDRESS, page.data) };
  }

  private async findRead(id: string): Promise<IpAddressRead> {
    const [read] = await withTags(this.tagAssignments, TagObjectType.IP_ADDRESS, [
      await this.ipaddressRepository.findReadById(id),
    ]);
    return read;
  }

  async createIpAddress(input: CreateIpAddressRequest): Promise<IpAddressRead> {
    this.contextService.requirePermission('ipam', 'create');
    if (input.natInsideId) await this.ipaddressRepository.assertNatInsideValid(null, input.natInsideId);
    // A cross-org interfaceId would pin this IP onto a foreign device; `!= null` (not truthiness) so a
    // falsy-but-present value can't silently skip the guard.
    if (input.interfaceId != null) await this.ipaddressRepository.assertInterfaceInOrg(input.interfaceId);
    const normalizedAddress = await this.ipaddressRepository.normalizeAddress(input.address);
    const entity = IpAddressEntity.create(input, this.contextService.organizationId, normalizedAddress);
    await this.ipaddressRepository.ensureVrf(entity);
    const created = await this.ipaddressRepository.createWithConflictGuard(entity);
    await this.deviceTelemetrySync.markIpAddressesDirty([created.id]);
    // A device-interface IP is a DHCP reservation — republish its prefix eagerly.
    await this.dhcpPublisher.republishForIpAddress(created.id);
    await this.netplanLive.forInterface(created.interfaceId);
    return this.findRead(created.id);
  }

  async updateIpAddress(id: string, input: UpdateIpAddressRequest): Promise<IpAddressRead> {
    this.contextService.requirePermission('ipam', 'update');
    if (input.natInsideId) await this.ipaddressRepository.assertNatInsideValid(id, input.natInsideId);
    // Cross-org ownership guard for an interface assign; null/absent (clear or no-op) skip it.
    if (input.interfaceId != null) await this.ipaddressRepository.assertInterfaceInOrg(input.interfaceId);
    const before = await this.ipaddressRepository.restore(id);
    const reassignError = await this.ipaddressRepository.primaryIpReassignError(
      id,
      before.interfaceId,
      input.interfaceId,
    );
    if (reassignError) throw new BadRequestException(reassignError);
    const previousVrfId = before.vrfId;
    const entity = IpAddressEntity.restore(before);
    entity.applyUpdate(input);
    // A prefix's VRRP VIP must stay unbound — an actual VRF change or an interface assign would violate that; one pre-flight covers both arms, and updateWithConflictGuard re-asserts it in-tx under the shared IP lock (TOCTOU close).
    // Gate the VRF arm on the value delta (not `changes.vrfId`, which a same-value PATCH also sets) so a no-op resend isn't rejected.
    const vrfChanged = previousVrfId !== entity.state.vrfId;
    if (vrfChanged || input.interfaceId != null) {
      await this.ipaddressRepository.ensureNotInUseAsVrrpVip(id);
    }
    await this.ipaddressRepository.ensureVrf(entity);
    const updated = await this.ipaddressRepository.updateWithConflictGuard(entity, before, vrfChanged);
    await this.deviceTelemetrySync.markIpAddressesDirty([updated.id, before.natInsideId]);
    await this.deviceTelemetrySync.markInterfacesDirty([before.interfaceId]);
    await this.dhcpPublisher.republishForIpAddress(updated.id);
    // A VRF move relocates the IP to another prefix — republish the OLD prefix too or its atom keeps serving the stale reservation.
    if (vrfChanged) {
      await this.dhcpPublisher.republishForReservation(
        before.address,
        this.contextService.organizationId,
        previousVrfId,
      );
    }
    await this.netplanLive.forInterface(updated.interfaceId);
    if (before.interfaceId !== updated.interfaceId) await this.netplanLive.forInterface(before.interfaceId);
    return this.findRead(updated.id);
  }

  async archiveIpAddress(id: string): Promise<IpAddress> {
    this.contextService.requirePermission('ipam', 'delete');
    const before = await this.ipaddressRepository.restore(id);
    // Pre-flight fast fail: archiving a VIP IP would leave the prefix pointing at a soft-deleted IP with its Redis atom never torn down.
    await this.ipaddressRepository.ensureNotInUseAsVrrpVip(id);
    const entity = IpAddressEntity.restore(before);
    entity.archive();
    // archiveUnderLock (not a bare save) re-asserts the check in-tx — TOCTOU close vs a concurrent setPrefixVrrpVip.
    const { archived, releasedDeviceIds } = await this.ipaddressRepository.archiveUnderLock(entity, before);
    await this.afterArchive(archived, releasedDeviceIds);
    return archived;
  }

  /** Runs after an archive commits: republishes DHCP for the address and refreshes its interface's netplan. */
  async afterArchive(archived: IpAddress, releasedDeviceIds: string[]): Promise<void> {
    await this.deviceTelemetrySync.markIpAddressesDirty([archived.id]);
    this.deviceTelemetrySync.markDirty(releasedDeviceIds);
    if (releasedDeviceIds.length > 0) {
      const audit = this.contextService.buildAuditPayload();
      this.logger.log(
        `IP ${archived.address} archived${describeReleasedSlots(releasedDeviceIds)} | actor=${audit.triggeredByEmail} (${audit.triggeredBy})`,
      );
    }
    await this.dhcpPublisher.republishForIpAddress(archived.id);
    await this.netplanLive.forInterface(archived.interfaceId);
  }
}
