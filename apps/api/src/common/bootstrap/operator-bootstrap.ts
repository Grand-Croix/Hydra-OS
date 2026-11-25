import { INestApplicationContext, Logger } from '@nestjs/common';
import { OrganizationMembershipRole, TenantType } from '@repo/database';
import { PrismaClient } from '../../prisma/prisma.client';
import { OPERATOR_POLICY, type OperatorPolicy } from '../authz/operator-policy';
import { BRAND_NAME } from '../branding';
import { operatorEmail, operatorOrgId, operatorOrgName, operatorPassword } from './operator-env';
import { seedAccount } from './seed-account';

// SECURITY: the default credential is a well-known first-boot login — set HYDRAOS_OPERATOR_PASSWORD or rotate after first login on any internet-reachable deployment.
const DEFAULT_ORG_ID = '00000000-0000-0000-0000-000000000000';
const DEFAULT_ORG_NAME = BRAND_NAME;
const DEFAULT_ADMIN_EMAIL = 'admin@brokkr.local';
const DEFAULT_ADMIN_PASSWORD = 'brokkr';
const OPERATOR_TENANT_TYPE = TenantType.SupplyCustomer;

export async function bootstrapInstanceOperator(app: INestApplicationContext): Promise<void> {
  const logger = new Logger('OperatorBootstrap');

  const policy = app.get<OperatorPolicy>(OPERATOR_POLICY);
  if (!policy.isInstanceOperator({ isInstanceOperator: true })) {
    logger.log('Operator policy denies designation (managed edition) — skipping operator bootstrap');
    return;
  }

  const orgId = operatorOrgId(process.env) ?? DEFAULT_ORG_ID;
  const orgName = operatorOrgName(process.env) ?? DEFAULT_ORG_NAME;
  const email = operatorEmail(process.env) ?? DEFAULT_ADMIN_EMAIL;
  const password = operatorPassword(process.env) ?? DEFAULT_ADMIN_PASSWORD;

  const prisma = app.get(PrismaClient);

  // Partial-unique index allows one operator org — demote any prior holder in the same transaction in case HYDRAOS_OPERATOR_ORG_ID changed between boots.
  const org = await prisma.$transaction(async (tx) => {
    await tx.organization.updateMany({
      where: { isInstanceOperator: true, id: { not: orgId } },
      data: { isInstanceOperator: false },
    });
    return tx.organization.upsert({
      where: { id: orgId },
      update: { isInstanceOperator: true },
      create: {
        id: orgId,
        name: orgName,
        tenantType: OPERATOR_TENANT_TYPE,
        isInstanceOperator: true,
      },
    });
  });

  await seedAccount(prisma, {
    email,
    name: 'Admin',
    firstName: 'Admin',
    lastName: 'User',
    organizationId: org.id,
    role: OrganizationMembershipRole.Owner,
    password,
    rotateCredential: false,
  });

  logger.log(`Instance operator ready: org "${orgName}" (${org.id}), admin Owner ${email}`);
}
