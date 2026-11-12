import { Injectable, Logger } from '@nestjs/common';
import type { AllocationContext, DeviceAttrs, FleetAllocator, InventoryClient } from '@repo/stack-core';
import { PrismaClient } from 'src/prisma/prisma.client';

// Only org-reserved, idle Servers in the stack's zone. Bound hosts are excluded via the engine's
// `excluded` set; nothing at the database level stops two engines binding the same Server.
@Injectable()
export class OrgDeviceAllocator implements FleetAllocator, InventoryClient {
  private readonly log = new Logger(OrgDeviceAllocator.name);

  // Empty means any lifecycle status is allocatable.
  private readonly allowedStatuses: ReadonlySet<string>;

  constructor(private readonly prisma: PrismaClient) {
    const raw = (process.env.STACK_ALLOCATABLE_STATUSES ?? '').trim();
    this.allowedStatuses = new Set(
      raw === '' || raw === '*'
        ? []
        : raw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
    );
  }

  async availableDevices(excluded: ReadonlySet<string>, context?: AllocationContext): Promise<string[]> {
    const organizationId = context?.tenant;
    if (!organizationId) {
      this.log.warn('allocation requested without a tenant; returning no devices');
      return [];
    }

    const zoneId = context?.zone;
    if (!zoneId) {
      this.log.warn('allocation requested without a zone; returning no devices');
      return [];
    }

    const servers = await this.prisma.server.findMany({
      where: {
        device: { zoneId },
        serversInReservation: { some: { reservation: { customerId: organizationId } } },
        deployments: { none: { endDate: null } },
      },
      select: { id: true, lifecycleStatus: true },
      orderBy: { id: 'asc' },
    });

    return servers
      .filter((s) => this.allowedStatuses.size === 0 || this.allowedStatuses.has(String(s.lifecycleStatus)))
      .map((s) => s.id)
      .filter((id) => !excluded.has(id));
  }

  // Returning {} keeps the engine's synthetic topology attrs; undefined means not found.
  async fetchDevice(rentalId: string): Promise<DeviceAttrs | undefined> {
    const server = await this.prisma.server.findUnique({ where: { id: rentalId }, select: { id: true } });
    if (!server) return undefined;
    return {};
  }
}
