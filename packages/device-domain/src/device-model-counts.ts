import type { PrismaClient } from '@repo/database';
import { slugify } from '@repo/utils';

/** Device models per manufacturer id; manufacturers with none read as 0. */
export async function deviceModelCountsByManufacturer(
  prisma: Pick<PrismaClient, 'deviceModel'>,
  manufacturerIds: string[],
): Promise<(manufacturerId: string) => number> {
  if (manufacturerIds.length === 0) return () => 0;
  const groups = await prisma.deviceModel.groupBy({
    by: ['manufacturerId'],
    where: { manufacturerId: { in: manufacturerIds } },
    _count: { _all: true },
  });
  const counts = new Map(groups.map((group) => [group.manufacturerId, group._count._all]));
  return (manufacturerId) => counts.get(manufacturerId) ?? 0;
}

/** Zone controller `device_type` key of a device model; '' when the names hold no slug characters. */
export function deviceModelSlug(manufacturerName: string, model: string): string {
  return slugify(`${manufacturerName} ${model}`);
}
