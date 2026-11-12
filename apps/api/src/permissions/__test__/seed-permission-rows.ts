import type { Permission, PrismaClient } from '@repo/database';

/** Parallel int specs share one database; compound-key `upsert` (also in `seedPermissions`) races on (resource, action),
 * so seed rows here first: `createMany` + `skipDuplicates` is one `INSERT ... ON CONFLICT DO NOTHING`. */
export async function seedPermissionRows(
  prisma: Pick<PrismaClient, 'permission'>,
  definitions: readonly { resource: string; action: string; description: string }[],
): Promise<Permission[]> {
  await prisma.permission.createMany({
    data: definitions.map(({ resource, action, description }) => ({ resource, action, description })),
    skipDuplicates: true,
  });
  return prisma.permission.findMany({
    where: { OR: definitions.map(({ resource, action }) => ({ resource, action })) },
  });
}
