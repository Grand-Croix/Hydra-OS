import type { PrismaClient } from 'src/prisma/prisma.client';

export async function resolveUserEmails(
  prisma: Pick<PrismaClient, 'user'>,
  userIds: string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return new Map();
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, email: true } });
  return new Map(users.map((user) => [user.id, user.email]));
}
