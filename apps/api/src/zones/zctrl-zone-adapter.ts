import { DeviceRole } from '@repo/database';
import { PrismaClient } from 'src/prisma/prisma.client';

export type ZctrlZoneAdapterRow = {
  id: string;
  display: string;
};

export async function getZctrlsInZoneFromPrisma(prisma: PrismaClient, zoneId: string): Promise<ZctrlZoneAdapterRow[]> {
  const zctrls = await prisma.device.findMany({
    where: { zoneId, role: DeviceRole.Bridge, deletedAt: null },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });

  return zctrls.map((z) => ({ id: z.id, display: z.name }));
}
