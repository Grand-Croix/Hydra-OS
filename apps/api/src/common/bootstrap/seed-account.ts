import { hashPassword } from '@repo/auth';
import { requireSystemRoleId } from '@repo/auth/rbac';
import { OrganizationMembershipRole } from '@repo/database';
import { PrismaClient } from '../../prisma/prisma.client';

export interface SeedAccountSpec {
  email: string;
  name: string;
  firstName: string;
  lastName: string;
  organizationId: string;
  role: OrganizationMembershipRole;
  password: string;
  rotateCredential: boolean;
}

/** Upserts a verified user with a password credential and a membership; rotates an existing credential only when asked. */
export async function seedAccount(prisma: PrismaClient, spec: SeedAccountSpec): Promise<{ userId: string }> {
  const user = await prisma.user.upsert({
    where: { email: spec.email },
    update: {},
    create: {
      email: spec.email,
      emailVerified: true,
      name: spec.name,
      firstName: spec.firstName,
      lastName: spec.lastName,
    },
  });

  const credential = await prisma.account.findFirst({ where: { userId: user.id, providerId: 'credential' } });
  if (!credential) {
    await prisma.account.create({
      data: {
        userId: user.id,
        accountId: user.id,
        providerId: 'credential',
        password: await hashPassword(spec.password),
      },
    });
  } else if (spec.rotateCredential) {
    await prisma.account.update({
      where: { id: credential.id },
      data: { password: await hashPassword(spec.password) },
    });
  }

  const assignedRoleId = await requireSystemRoleId(prisma, spec.role);
  await prisma.member.upsert({
    where: { userId_organizationId: { userId: user.id, organizationId: spec.organizationId } },
    update: { role: spec.role, assignedRoleId, deletedAt: null },
    create: {
      userId: user.id,
      organizationId: spec.organizationId,
      role: spec.role,
      assignedRoleId,
      isDefaultOrg: true,
    },
  });

  return { userId: user.id };
}
