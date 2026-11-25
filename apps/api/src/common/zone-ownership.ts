import { NotFoundException } from '@nestjs/common';
import type { PrismaClient } from 'src/prisma/prisma.client';

// the supplier org owns a device; one without a supplier belongs to its zone's org
export function deviceOwningOrganizationId(device: {
  supplierId: string | null;
  zone?: { organizationId: string } | null;
}): string | null {
  return device.supplierId ?? device.zone?.organizationId ?? null;
}

export async function requireZoneOwnership(
  prisma: Pick<PrismaClient, 'zone'>,
  zoneId: string,
  organizationId: string,
): Promise<{ id: string; organizationId: string }> {
  const zone = await prisma.zone.findUnique({
    where: { id: zoneId },
    select: { id: true, organizationId: true, deletedAt: true },
  });
  if (!zone || zone.deletedAt || zone.organizationId !== organizationId) {
    throw new NotFoundException('Zone not found');
  }
  return zone;
}
