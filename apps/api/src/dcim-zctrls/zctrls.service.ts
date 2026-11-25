import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import type { UpdateZoneControllerRequest, ZoneControllerResponse, ZoneControllersQuery } from '@repo/api-client';
import { DeviceRole, Prisma, TagObjectType } from '@repo/database';
import { paginateQuery } from '@repo/database/pagination';
import {
  bridgeListPaginationConfig,
  type DeviceCoreExtras,
  deviceCoreInclude,
  deviceListWhere,
  deviceStatusToSlug,
  loadDeviceCoreExtras,
  loadZonePrefixByIp,
  presentDeviceCore,
} from '@repo/device-domain';
import { TagAssignmentRepository, taggedWhereClause } from '@repo/tags';
import Redis from 'ioredis';
import { ContextService } from 'src/common/context/context.service';
import { Logger } from 'src/common/decorators/logger.decorator';
import { getErrorMessage } from 'src/common/error-utils';
import { toInterfaceResponse } from 'src/common/interface-response.utils';
import { REDIS_CLIENT } from 'src/common/redis';
import { DeviceCoreUpdateEffects } from 'src/device-telemetry/device-core-update-effects.service';
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { lookupZctrlPresence, OFFLINE_PRESENCE, type ZctrlPresence } from './zctrl-presence.overlay';
import { ZctrlRecord } from './zctrl.record';

const zctrlInclude = {
  ...deviceCoreInclude,
  interfaces: { where: { deletedAt: null }, include: { ipAddresses: { where: { deletedAt: null } } } },
} satisfies Prisma.DeviceInclude;

type ZctrlDevice = Prisma.DeviceGetPayload<{ include: typeof zctrlInclude }>;

@Injectable()
export class ZctrlsService {
  constructor(
    private readonly contextService: ContextService,
    private readonly prisma: PrismaClient,
    private readonly tagAssignments: TagAssignmentRepository,
    private readonly deviceCoreEffects: DeviceCoreUpdateEffects,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Logger(ZctrlsService.name) private readonly logger: LoggerService,
  ) {}

  private async presenceFor(devices: ZctrlDevice[]): Promise<Map<string, ZctrlPresence>> {
    try {
      return await lookupZctrlPresence(this.redis, devices);
    } catch (error) {
      this.logger.warn(`Redis presence lookup failed, falling back to offline: ${getErrorMessage(error)}`);
      return new Map();
    }
  }

  private get organizationId(): string {
    return this.contextService.requireIdentity.organization.id;
  }

  private mapZctrl(
    device: ZctrlDevice,
    presence: ZctrlPresence,
    { tags, cables }: DeviceCoreExtras,
  ): ZoneControllerResponse {
    return {
      id: device.id,
      name: device.name,
      nickname: device.nickname,
      type: 'managed',
      datacenter: { id: device.zoneId ?? '', name: device.zone?.name ?? '' },
      // NICs come from the durable DB inventory (ZctrlPresenceReconcilerService syncs it from spoke presence); presence supplies only liveness (online/leader) below.
      interfaces: device.interfaces.map(toInterfaceResponse),
      ...presentDeviceCore(device, tags, cables),
      status: deviceStatusToSlug(device.status).toLowerCase(),
      online: presence.online,
      is_leader: presence.isLeader,
      created_at: device.createdAt.toISOString(),
      updated_at: device.updatedAt.toISOString(),
      active_plugins: presence.activePlugins,
    };
  }

  private async present(devices: ZctrlDevice[]): Promise<ZoneControllerResponse[]> {
    const ids = devices.map((device) => device.id);
    const [presence, extras] = await Promise.all([
      this.presenceFor(devices),
      loadDeviceCoreExtras(ActiveRecordRegistry.client, this.tagAssignments, ids),
    ]);
    return devices.map((device) =>
      this.mapZctrl(device, presence.get(device.id) ?? OFFLINE_PRESENCE, extras(device.id)),
    );
  }

  async getZctrlsPaginated(query: ZoneControllersQuery) {
    this.contextService.requirePermission('dcim', 'read');
    const where: Prisma.DeviceWhereInput = {
      ...deviceListWhere(query),
      ...(await taggedWhereClause(this.prisma, TagObjectType.DEVICE, query.tagId)),
      role: DeviceRole.Bridge,
      supplierId: this.organizationId,
      deletedAt: null,
    };
    const page = await paginateQuery<ZctrlDevice>(this.prisma.device, query, bridgeListPaginationConfig, {
      where,
      include: zctrlInclude,
    });
    return { data: await this.present(page.data), meta: page.meta };
  }

  async getZctrlById(zctrlId: string): Promise<ZoneControllerResponse> {
    this.contextService.requirePermission('dcim', 'read');
    const device = await this.prisma.device.findUnique({
      where: { id: zctrlId, role: DeviceRole.Bridge, supplierId: this.organizationId, deletedAt: null },
      include: zctrlInclude,
    });

    if (!device) {
      throw new NotFoundException('Zone controller not found');
    }

    const [zctrl] = await this.present([device]);
    await this.enrichInterfacePrefixes(device.zoneId, zctrl);
    return zctrl;
  }

  async updateZctrl(zctrlId: string, input: UpdateZoneControllerRequest): Promise<ZoneControllerResponse> {
    // Checked before the write, since the response re-read needs it and would 403 after the commit.
    this.contextService.requirePermission('dcim', 'read');
    const { change } = await ZctrlRecord.updateByDeviceId(zctrlId, input);
    this.deviceCoreEffects.applied(change);
    return this.getZctrlById(zctrlId);
  }

  // Role is lowercased to match the web's `role === 'management'` check. Best-effort: a DB
  // failure leaves IPs without prefix info rather than 500ing the zone controller detail view.
  private async enrichInterfacePrefixes(zoneId: string | null, zctrl: ZoneControllerResponse): Promise<void> {
    if (!zoneId) return;
    // Exclude IPv6 up front so those IPs keep `prefix` absent (not null, matching the list
    // endpoint) and an IPv6-only zone controller skips the round-trip.
    const ipv4Ips = zctrl.interfaces.flatMap((i) => i.ip_addresses).filter((ip) => !ip.address.includes(':'));
    if (ipv4Ips.length === 0) return;

    try {
      const byId = await loadZonePrefixByIp(
        this.prisma,
        zoneId,
        ipv4Ips.map((ip) => ip.id),
      );
      for (const ip of ipv4Ips) {
        ip.prefix = byId.get(ip.id) ?? null;
      }
    } catch (error) {
      this.logger.warn(
        `enrichInterfacePrefixes failed for zone ${zoneId}, prefixes omitted: ${getErrorMessage(error)}`,
      );
    }
  }
}
