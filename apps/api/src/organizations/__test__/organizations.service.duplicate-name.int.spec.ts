import { PLUGIN_EVENT_BUS } from '@hydrahost/plugin-sdk';
import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ActiveRecordRegistry } from '@repo/active-record';
import { RbacResolverService } from '@repo/auth/rbac';
import { createPrismaClientOptions, TenantType } from '@repo/database';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { OperatorAudienceService } from 'src/common/authz/operator-audience';
import { SingleSupplyTenancyPolicy, SUPPLY_TENANCY_POLICY } from 'src/common/authz/supply-tenancy-policy';
import { ContextService } from 'src/common/context/context.service';
import { EventLogService } from 'src/event-log/event-log.service';
import { PrismaClient } from 'src/prisma/prisma.client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { OrganizationMembershipsRepository } from '../members/organization-members.repository';
import { OrganizationsRepository } from '../organizations.repository';
import { OrganizationsService } from '../organizations.service';
import { ALLOWED_ORG_TYPES } from '../organizations.tokens';

const connectionString = process.env.DATABASE_URL;
const PREFIX = `dup-org-${randomUUID().slice(0, 8)}`;

let prisma: PrismaClient;
let locker: Client;
let service: OrganizationsService;

const liveNamed = (name: string) =>
  prisma.organization.count({ where: { name: { equals: name, mode: 'insensitive' }, deletedAt: null } });

const create = (name: string, userId = 'u-dup-org') => service.create({ name, type: 'DemandCustomer' }, userId);

async function waitForBlockedBackends(blockerPid: number, count: number) {
  for (let waited = 0; waited < 3_000; waited += 50) {
    const { rows } = await locker.query<{ blocked: number }>(
      'SELECT count(*)::int AS blocked FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))',
      [blockerPid],
    );
    if ((rows[0]?.blocked ?? 0) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`fewer than ${count} backends waited on ${blockerPid} within 3s`);
}

describe.skipIf(!connectionString)('creating an organization whose name is taken (integration, live DB)', () => {
  beforeAll(async () => {
    prisma = new PrismaClient(createPrismaClientOptions({ connectionString: connectionString! }));
    ActiveRecordRegistry.configureForTest(prisma, null);
    locker = new Client({ connectionString });
    await locker.connect();

    const moduleRef = await Test.createTestingModule({
      providers: [
        OrganizationsService,
        OrganizationsRepository,
        { provide: PrismaClient, useValue: prisma },
        { provide: SUPPLY_TENANCY_POLICY, useValue: new SingleSupplyTenancyPolicy() },
        {
          provide: OrganizationMembershipsRepository,
          useValue: {
            requireSystemRoleId: vi.fn().mockResolvedValue('role-owner'),
            countLiveOwnedOrganizations: vi.fn().mockResolvedValue(0),
            create: vi.fn(),
          },
        },
        { provide: PLUGIN_EVENT_BUS, useValue: { emit: vi.fn() } },
        { provide: ContextService, useValue: {} },
        { provide: 'AUTH_SESSION_CACHE', useValue: null },
        { provide: ALLOWED_ORG_TYPES, useValue: { getAllowedOrgTypes: () => [TenantType.DemandCustomer] } },
        { provide: RbacResolverService, useValue: {} },
        { provide: OperatorAudienceService, useValue: {} },
        { provide: EventLogService, useValue: {} },
        { provide: `LoggerService${OrganizationsService.name}`, useValue: { log: vi.fn(), warn: vi.fn() } },
      ],
    }).compile();
    service = moduleRef.get(OrganizationsService);
  }, 60_000);

  afterAll(async () => {
    const orgIds = (
      await prisma.organization.findMany({ where: { name: { startsWith: PREFIX } }, select: { id: true } })
    ).map((o) => o.id);
    await prisma.deploymentProject.deleteMany({ where: { organizationId: { in: orgIds } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await locker.end();
    await prisma.$disconnect();
  }, 60_000);

  it('refuses the second create with the identical name with a 409 and keeps one organization', async () => {
    const name = `${PREFIX}-same`;
    await create(name);

    const second = create(name);

    await expect(second).rejects.toBeInstanceOf(ConflictException);
    await expect(second).rejects.toMatchObject({ status: 409 });
    expect(await liveNamed(name)).toBe(1);
  });

  it('treats a name that differs only in case as taken', async () => {
    const name = `${PREFIX}-case`;
    await create(name);

    await expect(create(name.toUpperCase())).rejects.toBeInstanceOf(ConflictException);
    expect(await liveNamed(name)).toBe(1);
  });

  it('lets the name of a deleted organization be reused', async () => {
    const name = `${PREFIX}-deleted`;
    await prisma.organization.create({ data: { name, tenantType: 'DemandCustomer', deletedAt: new Date() } });

    const created = await create(name);

    expect(created.name).toBe(name);
  });

  it('matches the name literally, not as a LIKE pattern', async () => {
    await create(`${PREFIX}-abc`);

    const created = await create(`${PREFIX}-a_c`);

    expect(created.name).toBe(`${PREFIX}-a_c`);
  });

  it('lets only one of two concurrent same-name creates through', async () => {
    const name = `${PREFIX}-race`;
    await locker.query(`SELECT pg_advisory_lock(hashtext('organization_create'))`);
    const { rows } = await locker.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    const attempts = Promise.allSettled([create(name, 'u-dup-org-a'), create(name, 'u-dup-org-b')]);
    try {
      // Both creates queue on the lock, so neither has checked the name when it is released.
      await waitForBlockedBackends(rows[0]!.pid, 2);
    } finally {
      await locker.query(`SELECT pg_advisory_unlock(hashtext('organization_create'))`);
    }

    const results = await attempts;

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const refused = results.flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
    expect(refused).toHaveLength(1);
    expect(refused[0]).toBeInstanceOf(ConflictException);
    expect(await liveNamed(name)).toBe(1);
  });
});
