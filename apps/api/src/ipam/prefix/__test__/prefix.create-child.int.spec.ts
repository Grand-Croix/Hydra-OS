import { ConflictException } from '@nestjs/common';
import type { CreatePrefixRequest } from '@repo/api-client';
import { createPrismaClientOptions } from '@repo/database';
import { randomUUID } from 'crypto';
import { DesignationOperatorPolicy } from 'src/common/authz/operator-policy';
import { ContextService } from 'src/common/context/context.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PrefixRepository } from '../prefix.repository';
import { PrefixService } from '../prefix.service';

const connectionString = process.env.DATABASE_URL;

describe.skipIf(!connectionString)('PrefixService.createPrefix with a parentId (integration, live DB)', () => {
  let prisma: PrismaClient;
  let contextService: ContextService;
  let service: PrefixService;
  let organizationId: string;
  let vrfId: string;

  const logger = { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn(), verbose: vi.fn() };

  const create = (input: Omit<CreatePrefixRequest, 'vrfId'>) =>
    contextService.runAsSystem(organizationId, () => service.createPrefix({ ...input, vrfId }));

  const conflictMessageOf = (write: Promise<unknown>) =>
    write.then(
      () => 'created',
      (error: unknown) => (error instanceof ConflictException ? error.message : `not a conflict: ${String(error)}`),
    );

  beforeAll(async () => {
    prisma = new PrismaClient(createPrismaClientOptions({ connectionString: connectionString! }));
    contextService = new ContextService(new DesignationOperatorPolicy());
    service = new PrefixService(
      new PrefixRepository(prisma, contextService),
      {} as never,
      contextService,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      logger as never,
      {} as never,
    );

    const org = await prisma.organization.create({
      data: { name: `it-prefix-child-${randomUUID()}`, tenantType: 'SupplyCustomer' },
    });
    organizationId = org.id;
    vrfId = (await prisma.vrf.create({ data: { name: `prefix-child-${organizationId}`, organizationId } })).id;
  }, 60_000);

  afterAll(async () => {
    await prisma.$executeRaw`
      DELETE FROM "Changelog" c
      USING "Prefix" p
      WHERE c."tableName" = 'Prefix' AND c.pk = p.id::uuid AND p."organizationId" = ${organizationId}
    `;
    await prisma.prefix.deleteMany({ where: { organizationId } });
    await prisma.vrf.deleteMany({ where: { organizationId } });
    await prisma.organization.deleteMany({ where: { id: organizationId } });
    await prisma.$disconnect();
  });

  it('creates a child strictly inside its parent, and a grandchild under that child', async () => {
    const parent = await create({ prefix: '172.31.0.0/16' });

    const child = await create({ prefix: '172.31.232.0/24', parentId: parent.id });
    expect(child).toMatchObject({ prefix: '172.31.232.0/24', vrfId, parentId: parent.id });

    const grandchild = await create({ prefix: '172.31.232.128/25', parentId: child.id });
    expect(grandchild).toMatchObject({ prefix: '172.31.232.128/25', vrfId, parentId: child.id });
  });

  it('still rejects a child that overlaps an earlier sibling under the same parent, inside it or around it', async () => {
    const parent = await create({ prefix: '172.30.0.0/16' });
    await create({ prefix: '172.30.8.0/22', parentId: parent.id });

    expect(await conflictMessageOf(create({ prefix: '172.30.9.0/24', parentId: parent.id }))).toBe(
      'Prefix overlaps existing prefix 172.30.8.0/22',
    );
    expect(await conflictMessageOf(create({ prefix: '172.30.0.0/20', parentId: parent.id }))).toBe(
      'Prefix overlaps existing prefix 172.30.8.0/22',
    );
  });

  it('still rejects a create without a parentId that lands inside an existing prefix', async () => {
    await create({ prefix: '172.29.0.0/16' });

    expect(await conflictMessageOf(create({ prefix: '172.29.1.0/24' }))).toBe(
      'Prefix overlaps existing prefix 172.29.0.0/16',
    );
  });
});
