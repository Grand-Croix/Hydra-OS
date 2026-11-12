import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ActiveRecordRegistry } from '@repo/active-record';
import type { BridgeResponse, BridgesQuery } from '@repo/api-client';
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
import { LoggerService } from 'src/logger/logger.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { type BridgePresence, lookupBridgePresence, OFFLINE_PRESENCE } from './bridge-presence.overlay';

const bridgeInclude = {
  ...deviceCoreInclude,
  interfaces: { where: { deletedAt: null }, include: { ipAddresses: { where: { deletedAt: null } } } },
} satisfies Prisma.DeviceInclude;

type BridgeDevice = Prisma.DeviceGetPayload<{ include: typeof bridgeInclude }>;

@Injectable()
export class BridgesService {
  constructor(
    private readonly contextService: ContextService,
    private readonly prisma: PrismaClient,
    private readonly tagAssignments: TagAssignmentRepository,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Logger(BridgesService.name) private readonly logger: LoggerService,
  ) {}

  private async presenceFor(devices: BridgeDevice[]): Promise<Map<string, BridgePresence>> {
    try {
      return await lookupBridgePresence(this.redis, devices);
    } catch (error) {
      this.logger.warn(`Redis presence lookup failed, falling back to offline: ${getErrorMessage(error)}`);
      return new Map();
    }
  }

  private get organizationId(): string {
    return this.contextService.requireIdentity.organization.id;
  }

  private mapBridge(
    device: BridgeDevice,
    presence: BridgePresence,
    { tags, cables }: DeviceCoreExtras,
  ): BridgeResponse {
    return {
      id: device.id,
      name: device.name,
      type: 'managed',
      datacenter: { id: device.zoneId ?? '', name: device.zone?.name ?? '' },
      // NICs come from the durable DB inventory (BridgePresenceReconcilerService syncs it from spoke presence); presence supplies only liveness (online/leader) below.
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

  private async present(devices: BridgeDevice[]): Promise<BridgeResponse[]> {
    const ids = devices.map((device) => device.id);
    const [presence, extras] = await Promise.all([
      this.presenceFor(devices),
      loadDeviceCoreExtras(ActiveRecordRegistry.client, this.tagAssignments, ids),
    ]);
    return devices.map((device) =>
      this.mapBridge(device, presence.get(device.id) ?? OFFLINE_PRESENCE, extras(device.id)),
    );
  }

  async getBridgesPaginated(query: BridgesQuery) {
    this.contextService.requirePermission('dcim', 'read');
    const where: Prisma.DeviceWhereInput = {
      ...deviceListWhere(query),
      ...(await taggedWhereClause(this.prisma, TagObjectType.DEVICE, query.tagId)),
      role: DeviceRole.Bridge,
      supplierId: this.organizationId,
      deletedAt: null,
    };
    const page = await paginateQuery<BridgeDevice>(this.prisma.device, query, bridgeListPaginationConfig, {
      where,
      include: bridgeInclude,
    });
    return { data: await this.present(page.data), meta: page.meta };
  }

  async getBridgeById(bridgeId: string): Promise<BridgeResponse> {
    this.contextService.requirePermission('dcim', 'read');
    const device = await this.prisma.device.findUnique({
      where: { id: bridgeId, role: DeviceRole.Bridge, supplierId: this.organizationId, deletedAt: null },
      include: bridgeInclude,
    });

    if (!device) {
      throw new NotFoundException('Bridge not found');
    }

    const [bridge] = await this.present([device]);
    await this.enrichInterfacePrefixes(device.zoneId, bridge);
    return bridge;
  }

  // Role is lowercased to match the web's `role === 'management'` check. Best-effort: a DB
  // failure leaves IPs without prefix info rather than 500ing the bridge detail view.
  private async enrichInterfacePrefixes(zoneId: string | null, bridge: BridgeResponse): Promise<void> {
    if (!zoneId) return;
    // Exclude IPv6 up front so those IPs keep `prefix` absent (not null, matching the list
    // endpoint) and an IPv6-only bridge skips the round-trip.
    const ipv4Ips = bridge.interfaces.flatMap((i) => i.ip_addresses).filter((ip) => !ip.address.includes(':'));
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
