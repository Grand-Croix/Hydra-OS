// Proves the sandbox seed and the automation key seed make the same database calls through the boot seed list as on their own.
// Setup: the two seeds are real over a Prisma double that records each call; the other five seeder modules are mocks.
import { type INestApplicationContext, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { RbacService } from '@repo/auth/rbac';
import { type Prisma } from '@repo/database';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PrismaClient } from '../../../prisma/prisma.client';
import { runBootSeeds } from '../boot-seeds';
import { seedOperatorAutomationKey } from '../seed-operator-automation-key';
import { seedSandbox } from '../seed-sandbox';

vi.mock('../seed-rbac', () => ({ seedRbac: vi.fn() }));
vi.mock('../operator-bootstrap', () => ({ bootstrapInstanceOperator: vi.fn() }));
vi.mock('../seed-bypass-user', () => ({ seedBypassUser: vi.fn() }));
vi.mock('../seed-operator-sso', () => ({ seedOperatorSsoProvider: vi.fn() }));
vi.mock('../seed-sso-provider', () => ({ seedSsoProviders: vi.fn() }));

const ORG_ID = '11111111-1111-1111-1111-111111111111';
const ROLE_IDS: Record<string, string> = { owner: 'role-owner', member: 'role-member' };

const CATALOG = [
  { resource: 'organization', action: 'configure-sso', description: '' },
  { resource: 'organization', action: 'manage-owners', description: '' },
  { resource: 'device', action: 'read', description: '' },
  { resource: 'device', action: 'update', description: '' },
  { resource: 'api-key', action: 'create', description: '' },
];

function role(slug: string, permissions: string[], isOwnerCapable = false) {
  return {
    id: `role-${slug}`,
    slug,
    isSystem: true,
    organizationId: null,
    isOwnerCapable,
    rolePermissions: permissions.map((key) => {
      const [resource, action] = key.split(':');
      return { permission: { resource, action } };
    }),
  };
}

const ADMIN_PERMISSIONS = ['organization:configure-sso', 'device:read', 'device:update', 'api-key:create'];
const ROLES = [
  role('owner', [...ADMIN_PERMISSIONS, 'organization:manage-owners'], true),
  role('admin', ADMIN_PERMISSIONS),
  role('member', ['device:read']),
];

type CallLog = Array<[string, unknown[]]>;

function makePrisma(log: CallLog) {
  const method = <T>(name: string, result: T) =>
    vi.fn((...args: unknown[]) => {
      log.push([name, args]);
      return Promise.resolve(result);
    });
  const prisma = {
    organization: {
      upsert: method('organization.upsert', {}),
      findUnique: method('organization.findUnique', { deletedAt: null }),
    },
    organizationMemberRole: {
      findMany: vi.fn((args: { where: { slug: string } }) => {
        log.push(['organizationMemberRole.findMany', [args]]);
        return Promise.resolve([{ id: ROLE_IDS[args.where.slug] }]);
      }),
      findUnique: method('organizationMemberRole.findUnique', null),
      create: method('organizationMemberRole.create', {}),
    },
    permission: {
      findMany: vi.fn((args: { where: { OR: { resource: string; action: string }[] } }) => {
        log.push(['permission.findMany', [args]]);
        return Promise.resolve(
          args.where.OR.map(({ resource, action }) => ({ id: `permission-${resource}:${action}`, resource, action })),
        );
      }),
    },
    user: {
      upsert: vi.fn((args: { where: { email: string } }) => {
        log.push(['user.upsert', [args]]);
        return Promise.resolve({ id: `user-${args.where.email}` });
      }),
      findUnique: method('user.findUnique', null),
      create: method('user.create', { id: 'user-automation' }),
    },
    account: {
      findFirst: method('account.findFirst', null),
      create: method('account.create', {}),
      update: method('account.update', {}),
    },
    member: {
      upsert: method('member.upsert', {}),
      findUnique: method('member.findUnique', null),
      create: method('member.create', {}),
      update: method('member.update', {}),
    },
    apiKey: {
      findFirst: method('apiKey.findFirst', null),
      findUnique: method('apiKey.findUnique', null),
      create: method('apiKey.create', {}),
      update: method('apiKey.update', {}),
    },
    $transaction: vi.fn((run: (tx: unknown) => Promise<unknown>) => run(prisma)),
  };
  return prisma;
}

const withoutSalt = (_key: string, value: unknown) =>
  typeof value === 'string' && /^\$2[aby]\$/.test(value) ? 'bcrypt' : value;

async function writesOf(run: (app: INestApplicationContext) => Promise<void>): Promise<string> {
  const log: CallLog = [];
  const prisma = makePrisma(log);
  const permissionLookup = new RbacService(prisma as never, { permissions: [], systemRoles: [] });
  const rbac = {
    listAllPermissions: vi.fn(() => CATALOG),
    listOrganizationRoles: vi.fn().mockResolvedValue(ROLES),
    isOwnerCapable: vi.fn(() => false),
    resolvePermissionRecords: vi.fn((keys: string[], tx?: Prisma.TransactionClient) =>
      permissionLookup.resolvePermissionRecords(keys, tx),
    ),
    withOwnerLock: vi.fn((organizationId: string, run: (tx: unknown) => Promise<unknown>) => {
      log.push(['rbac.withOwnerLock', [organizationId]]);
      return run(prisma);
    }),
  };
  const app = await Test.createTestingModule({
    providers: [
      { provide: PrismaClient, useValue: prisma },
      { provide: RbacService, useValue: rbac },
    ],
  }).compile();

  await run(app);

  return JSON.stringify(log, withoutSalt);
}

describe('boot seed outputs', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.stubEnv('BROKKR_SANDBOX', 'false');
    vi.stubEnv('HYDRAOS_BOOTSTRAP_API_KEY', '');
    vi.stubEnv('HYDRAOS_OPERATOR_ORG_ID', ORG_ID);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('the sandbox seed writes the same rows through the runner', async () => {
    vi.stubEnv('BROKKR_SANDBOX', 'true');
    vi.stubEnv('SEED_PASSWORD', 'correct-horse-battery-staple');
    vi.stubEnv('ADMIN_HYDRAOS_API_KEY', 'brk_sandbox_operator_key');

    const direct = await writesOf((app) => seedSandbox(app));
    const viaRunner = await writesOf((app) => runBootSeeds(app));

    expect(direct).toContain('apiKey.create');
    expect(viaRunner).toBe(direct);
  });

  it('the automation key seed writes the same rows through the runner', async () => {
    vi.stubEnv('HYDRAOS_BOOTSTRAP_API_KEY', `brk_${'a1B2c3D4'.repeat(6)}`);
    vi.stubEnv('HYDRAOS_BOOTSTRAP_API_KEY_PERMISSIONS', 'organization:configure-sso');

    const direct = await writesOf((app) => seedOperatorAutomationKey(app));
    const viaRunner = await writesOf((app) => runBootSeeds(app));

    expect(direct).toContain('rbac.withOwnerLock');
    expect(direct).toContain('organizationMemberRole.create');
    expect(direct).toContain('apiKey.create');
    expect(viaRunner).toBe(direct);
  });
});
