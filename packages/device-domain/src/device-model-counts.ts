import type { PrismaClient } from '@repo/database';

/** Device models per manufacturer, joined case-insensitively by name (`DeviceModel.manufacturer` is a plain string) so the count matches the `listDeviceModels?manufacturer=` filter. */
export async function deviceModelCountsByManufacturer(
  prisma: Pick<PrismaClient, 'deviceModel'>,
  names: string[],
): Promise<(name: string) => number> {
  const counts = new Map<string, number>();
  if (names.length > 0) {
    const groups = await prisma.deviceModel.groupBy({
      by: ['manufacturer'],
      where: { manufacturer: { in: names, mode: 'insensitive' } },
      _count: { _all: true },
    });
    for (const group of groups) {
      const key = group.manufacturer.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + group._count._all);
    }
  }
  return (name) => counts.get(name.toLowerCase()) ?? 0;
}
