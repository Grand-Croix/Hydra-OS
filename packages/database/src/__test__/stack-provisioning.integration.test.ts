import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../index.js';
import { PG_UNIQUE_VIOLATION, extractPgErrorCode } from './test-utils.js';

const connectionString = process.env.DATABASE_URL;

describe('StackProvisioning (stackId, hostId) uniqueness and Stack cascade', () => {
  if (!connectionString) {
    it.todo('skipped: DATABASE_URL not set — constraint assertions require a live Postgres instance');
    return;
  }

  let prisma: PrismaClient;
  const createdOrgIds: string[] = [];

  const newStack = async (suffix: string) => {
    const org = await prisma.organization.create({
      data: { name: `stack-prov-test-${suffix}-${Date.now()}`, tenantType: 'DemandCustomer' },
    });
    createdOrgIds.push(org.id);
    return prisma.stack.create({ data: { name: `stack-${suffix}`, doc: {}, organizationId: org.id } });
  };

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    for (const orgId of createdOrgIds) {
      await prisma.stack.deleteMany({ where: { organizationId: orgId } });
      await prisma.organization.deleteMany({ where: { id: orgId } });
    }
    await prisma.$disconnect();
  });

  it('refuses a second provisioning row for the same host of the same stack', async () => {
    const stack = await newStack('dup');
    await prisma.stackProvisioning.create({ data: { stackId: stack.id, hostId: 'host-1', requestId: 'r1' } });

    const duplicate = prisma.stackProvisioning.create({
      data: { stackId: stack.id, hostId: 'host-1', requestId: 'r2' },
    });

    const error = await duplicate.catch((e: unknown) => e);
    expect(extractPgErrorCode(error)).toMatch(new RegExp(`^(${PG_UNIQUE_VIOLATION}|P2002)$`));
  });

  it('lets two stacks each record the same host id', async () => {
    const a = await newStack('a');
    const b = await newStack('b');

    await prisma.stackProvisioning.create({ data: { stackId: a.id, hostId: 'shared', requestId: 'ra' } });
    await prisma.stackProvisioning.create({ data: { stackId: b.id, hostId: 'shared', requestId: 'rb' } });

    expect(await prisma.stackProvisioning.count({ where: { hostId: 'shared', stackId: { in: [a.id, b.id] } } })).toBe(
      2,
    );
  });

  it('removes provisioning rows when their stack is hard-deleted', async () => {
    const stack = await newStack('cascade');
    await prisma.stackProvisioning.create({ data: { stackId: stack.id, hostId: 'host-1', requestId: 'r1' } });

    await prisma.stack.delete({ where: { id: stack.id } });

    expect(await prisma.stackProvisioning.count({ where: { stackId: stack.id } })).toBe(0);
  });
});
