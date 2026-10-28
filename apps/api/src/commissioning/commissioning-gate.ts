import type { ContextService } from 'src/common/context/context.service';
import { requireZoneOwnership } from 'src/common/zone-ownership';
import type { PrismaClient } from 'src/prisma/prisma.client';

export function requireCommissioningRole(context: ContextService): void {
  context.requirePermission('device', 'create');
}

// every commissioning read and mutation asks the same two questions in this order
export async function requireCommissioningZone(
  context: ContextService,
  prisma: PrismaClient,
  zoneId: string,
): Promise<{ id: string; organizationId: string }> {
  requireCommissioningRole(context);
  return requireZoneOwnership(prisma, zoneId, context.organizationId);
}
