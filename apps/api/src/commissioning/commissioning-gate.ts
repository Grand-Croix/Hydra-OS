import { NotFoundException } from '@nestjs/common';
import type { ContextService } from 'src/common/context/context.service';
import { requireZoneOwnership } from 'src/common/zone-ownership';
import type { PrismaClient } from 'src/prisma/prisma.client';

export type CommissioningZone = { id: string; organizationId: string };

export function requireCommissioningRole(context: ContextService): void {
  context.requirePermission('device', 'create');
}

// every commissioning read and mutation asks the same two questions in this order
export async function requireCommissioningZone(
  context: ContextService,
  prisma: PrismaClient,
  zoneId: string,
): Promise<CommissioningZone> {
  requireCommissioningRole(context);
  return requireZoneOwnership(prisma, zoneId, context.organizationId);
}

// the operator plugin gates its callers itself; the zone's own org stands in for the caller's
export async function requireOperatorCommissioningZone(
  prisma: PrismaClient,
  zoneId: string,
): Promise<CommissioningZone> {
  const zone = await prisma.zone.findUnique({
    where: { id: zoneId },
    select: { id: true, organizationId: true, deletedAt: true },
  });
  if (!zone || zone.deletedAt) throw new NotFoundException('Zone not found');
  return { id: zone.id, organizationId: zone.organizationId };
}
