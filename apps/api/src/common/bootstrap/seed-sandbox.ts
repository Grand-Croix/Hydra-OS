import { INestApplicationContext, Logger } from '@nestjs/common';
import { OrganizationMembershipRole, TenantType } from '@repo/database';
import { isSandbox } from '@repo/utils';
import { createHash } from 'node:crypto';
import { PrismaClient } from '../../prisma/prisma.client';
import { seedAccount } from './seed-account';

const DEFAULT_OPERATOR_ORG_ID = '00000000-0000-0000-0000-000000000000';
const DEMAND_ORG_ID = '00000000-0000-0000-0000-000000000001';
const SUPPLY_ORG_ID = '00000000-0000-0000-0000-000000000002';
const OPERATOR_API_KEY_NAME = 'sandbox operator lifecycle (admin-api)';

interface SandboxOrg {
  id: string;
  name: string;
  tenantType: TenantType;
}

interface SandboxAccount {
  email: string;
  firstName: string;
  lastName: string;
  org: SandboxOrg;
  role: OrganizationMembershipRole;
}

const DEMAND_ORG: SandboxOrg = { id: DEMAND_ORG_ID, name: 'Demand Org', tenantType: TenantType.DemandCustomer };
const SUPPLY_ORG: SandboxOrg = { id: SUPPLY_ORG_ID, name: 'Supply Org', tenantType: TenantType.SupplyCustomer };

/** The accounts the sandbox owner secret names; one password for all, from SEED_PASSWORD. The first is the operator org's Owner. */
export function sandboxAccounts(operatorOrgId: string): SandboxAccount[] {
  const operator: SandboxOrg = { id: operatorOrgId, name: 'Hydra Host', tenantType: TenantType.SupplyCustomer };
  return [
    {
      email: 'admin@brokkr.local',
      firstName: 'Admin',
      lastName: 'Sandbox',
      org: operator,
      role: OrganizationMembershipRole.Owner,
    },
    {
      email: 'member@brokkr.local',
      firstName: 'Member',
      lastName: 'Sandbox',
      org: operator,
      role: OrganizationMembershipRole.Member,
    },
    {
      email: 'supply@brokkr.local',
      firstName: 'Supply',
      lastName: 'Sandbox',
      org: SUPPLY_ORG,
      role: OrganizationMembershipRole.Owner,
    },
    {
      email: 'demand@brokkr.local',
      firstName: 'Demand',
      lastName: 'Sandbox',
      org: DEMAND_ORG,
      role: OrganizationMembershipRole.Owner,
    },
  ];
}

/** The stored form of an API key: the way the Better Auth api-key plugin hashes it. */
export function hashApiKey(plaintext: string): string {
  return createHash('sha256').update(plaintext, 'utf8').digest('base64url');
}

/** Seeds the sandbox organizations, their sign-in accounts, and the operator API key the admin panel uses; a no-op outside sandbox mode. */
export async function seedSandbox(app: INestApplicationContext, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  if (!isSandbox(env)) return;
  const logger = new Logger('SandboxSeed');
  const password = env.SEED_PASSWORD;
  if (!password) throw new Error('[bootstrap] sandbox seed requires SEED_PASSWORD');
  const operatorApiKey = env.HUB_OPERATOR_API_KEY;
  if (!operatorApiKey) throw new Error('[bootstrap] sandbox seed requires HUB_OPERATOR_API_KEY');
  const operatorOrgId = env.BROKKR_ADMIN_ORG_ID || DEFAULT_OPERATOR_ORG_ID;
  const prisma = app.get(PrismaClient);

  let operatorOwnerId = '';
  for (const account of sandboxAccounts(operatorOrgId)) {
    await prisma.organization.upsert({
      where: { id: account.org.id },
      update: {},
      create: { id: account.org.id, name: account.org.name, tenantType: account.org.tenantType },
    });
    const { userId } = await seedAccount(prisma, {
      email: account.email,
      name: `${account.firstName} ${account.lastName}`,
      firstName: account.firstName,
      lastName: account.lastName,
      organizationId: account.org.id,
      role: account.role,
      password,
      rotateCredential: true,
    });
    if (account.org.id === operatorOrgId && account.role === OrganizationMembershipRole.Owner) operatorOwnerId = userId;
    logger.log(`sandbox account ${account.email} is ${account.role} of ${account.org.name}`);
  }

  const key = hashApiKey(operatorApiKey);
  const existing = await prisma.apiKey.findFirst({
    where: { name: OPERATOR_API_KEY_NAME, organizationId: operatorOrgId },
    select: { id: true, key: true },
  });
  if (existing && existing.key !== key) {
    await prisma.apiKey.update({
      where: { id: existing.id },
      data: { key, start: operatorApiKey.slice(0, 6), userId: operatorOwnerId, enabled: true },
    });
  }
  if (!existing) {
    await prisma.apiKey.create({
      data: {
        name: OPERATOR_API_KEY_NAME,
        start: operatorApiKey.slice(0, 6),
        prefix: 'brk_',
        key,
        userId: operatorOwnerId,
        organizationId: operatorOrgId,
        enabled: true,
        rateLimitEnabled: false,
      },
    });
  }
  logger.log('sandbox operator API key is in place for the admin panel');
}
