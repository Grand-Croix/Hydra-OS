import { PLUGIN_EVENT_BUS } from '@hydrahost/plugin-sdk';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PRISMA_CLIENT, RBAC_CONFIG, RbacService } from '@repo/auth/rbac';
import { OrganizationMembershipRole } from '@repo/database';
import { AuthType } from 'src/auth/identity-context';
import { ContextService } from 'src/common/context/context.service';
import { EventLogService } from 'src/event-log/event-log.service';
import { OrganizationSsoRepository } from 'src/organizations/sso/organization-sso.repository';
import { MAIN_APP_PERMISSIONS, MAIN_APP_SYSTEM_ROLES } from 'src/permissions/permissions.constants';
import { PrismaClient } from 'src/prisma/prisma.client';
import { describe, expect, it, vi } from 'vitest';
import { OrganizationRolesService } from '../../organization-roles.service';
import { OrganizationMembershipsRepository } from '../organization-members.repository';
import { OrganizationMembershipsService } from '../organization-members.service';

const ORG_A = 'org-a';
const ORG_B = 'org-b';

interface FakeUser {
  id: string;
  email: string;
  name: string;
  image: string | null;
  kind: 'Human' | 'Service';
  banned: boolean;
  banExpires: Date | null;
}

interface FakeMember {
  id: string;
  userId: string;
  organizationId: string;
  role: string;
  assignedRoleId: string;
  deletedAt: Date | null;
  isDefaultOrg: boolean | null;
  createdAt: Date;
}

interface MemberWhere {
  id?: string | { not: string };
  organizationId?: string;
  deletedAt?: null;
  user?: { kind?: string };
}

function systemPermissions(slug: string): string[] {
  const found = MAIN_APP_SYSTEM_ROLES.find((candidate) => candidate.slug === slug);
  if (!found) throw new Error(`missing system role ${slug}`);
  return found.permissions;
}

function roleRow(slug: string) {
  return {
    id: `role-${slug}`,
    name: slug.charAt(0).toUpperCase() + slug.slice(1),
    slug,
    description: null,
    isSystem: true,
    organizationId: null,
    templateId: null,
    archivedAt: null,
    rolePermissions: systemPermissions(slug).map((key) => {
      const separator = key.indexOf(':');
      return { permission: { resource: key.slice(0, separator), action: key.slice(separator + 1) } };
    }),
  };
}

const ROLES = new Map(['owner', 'admin', 'member', 'reader'].map((slug) => [`role-${slug}`, roleRow(slug)]));

function seed() {
  const created = new Date('2026-11-01T00:00:00.000Z');
  const user = (id: string, kind: FakeUser['kind']): FakeUser => ({
    id,
    email: kind === 'Human' ? `${id}@example.com` : `service+${id}@service-users.invalid`,
    name: id,
    image: null,
    kind,
    banned: false,
    banExpires: null,
  });
  const member = (id: string, userId: string, organizationId: string, slug: string): FakeMember => ({
    id,
    userId,
    organizationId,
    role: 'Member',
    assignedRoleId: `role-${slug}`,
    deletedAt: null,
    isDefaultOrg: null,
    createdAt: created,
  });
  const users = new Map(
    [
      user('human-owner', 'Human'),
      user('su-owner', 'Service'),
      user('su-member', 'Service'),
      user('human-b', 'Human'),
    ].map((entry) => [entry.id, entry]),
  );
  const members = [
    member('m-human-owner', 'human-owner', ORG_A, 'owner'),
    member('m-su-owner', 'su-owner', ORG_A, 'owner'),
    member('m-su-member', 'su-member', ORG_A, 'member'),
    member('m-human-b', 'human-b', ORG_B, 'owner'),
  ];
  return { users, members };
}

type Store = ReturnType<typeof seed>;

function requireUser(store: Store, id: string): FakeUser {
  const found = store.users.get(id);
  if (!found) throw new Error(`missing user ${id}`);
  return found;
}

function requireRole(id: string) {
  const found = ROLES.get(id);
  if (!found) throw new Error(`missing role ${id}`);
  return found;
}

function matches(store: Store, member: FakeMember, where: MemberWhere): boolean {
  if (typeof where.id === 'string' && member.id !== where.id) return false;
  if (typeof where.id === 'object' && member.id === where.id.not) return false;
  if (where.organizationId !== undefined && member.organizationId !== where.organizationId) return false;
  if (where.deletedAt === null && member.deletedAt !== null) return false;
  if (where.user?.kind !== undefined && requireUser(store, member.userId).kind !== where.user.kind) return false;
  return true;
}

function row(store: Store, member: FakeMember) {
  return {
    ...member,
    organization: { id: member.organizationId },
    user: requireUser(store, member.userId),
    assignedRole: requireRole(member.assignedRoleId),
  };
}

function makePrisma(store: Store) {
  const client = {
    $executeRaw: vi.fn(async () => 0),
    member: {
      findUnique: vi.fn(async (args: { where: MemberWhere }) => {
        const found = store.members.find((member) => matches(store, member, args.where));
        return found ? row(store, found) : null;
      }),
      findMany: vi.fn(async (args: { where: MemberWhere; skip?: number; take?: number }) => {
        const start = args.skip ?? 0;
        return store.members
          .filter((member) => matches(store, member, args.where))
          .slice(start, args.take === undefined ? undefined : start + args.take)
          .map((member) => row(store, member));
      }),
      count: vi.fn(
        async (args: { where: MemberWhere }) =>
          store.members.filter((member) => matches(store, member, args.where)).length,
      ),
      update: vi.fn(async (args: { where: { id: string }; data: { assignedRoleId?: string; deletedAt?: Date } }) => {
        const found = store.members.find((member) => member.id === args.where.id);
        if (!found) throw new Error(`missing member ${args.where.id}`);
        Object.assign(found, args.data);
        return row(store, found);
      }),
    },
    organizationMemberRole: {
      findUnique: vi.fn(async (args: { where: { id: string } }) => ROLES.get(args.where.id) ?? null),
      findMany: vi.fn(async (args: { where: { slug: string } }) =>
        [...ROLES.values()].filter((role) => role.slug === args.where.slug).map((role) => ({ id: role.id })),
      ),
    },
  };
  return { ...client, $transaction: vi.fn(async (fn: (tx: typeof client) => Promise<unknown>) => fn(client)) };
}

class FakeContext {
  authType: AuthType = AuthType.Session;
  userId = 'human-owner';
  email = 'human-owner@example.com';
  organizationId = ORG_A;
  permissions: ReadonlySet<string> = new Set(systemPermissions('owner'));
  requestId = 'req-1';
  finalized: string[] = [];

  get requireIdentity(): { authType: AuthType } {
    return { authType: this.authType };
  }

  hasPermission(resource: string, action: string): boolean {
    return this.permissions.has(`${resource}:${action}`);
  }

  pushIntent(resource: string, action: string): string {
    return `${resource}:${action}`;
  }

  requirePermission(resource: string, action: string): string {
    if (!this.hasPermission(resource, action)) {
      throw new ForbiddenException('You do not have permission to perform this action');
    }
    return this.pushIntent(resource, action);
  }

  finalizeIntents(handles: readonly string[]): void {
    this.finalized.push(...handles);
  }

  actorFields() {
    return { actorType: 'UI', actorId: this.userId, actorLabel: this.email, apiKeyId: null, apiKeyLabel: null };
  }

  requestFields() {
    return { method: 'DELETE', path: '/api/v1/organizations/members', ipAddress: null, userAgent: 'vitest' };
  }

  buildAuditPayload() {
    return { triggeredBy: this.userId, triggeredByEmail: this.email, organizationId: this.organizationId };
  }
}

async function harness() {
  const store = seed();
  const prisma = makePrisma(store);
  const context = new FakeContext();
  const eventLog = { recordInTransaction: vi.fn(async () => undefined) };
  const eventBus = { emit: vi.fn() };
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), verbose: vi.fn() };

  const moduleRef = await Test.createTestingModule({
    providers: [
      OrganizationMembershipsService,
      OrganizationMembershipsRepository,
      OrganizationRolesService,
      RbacService,
      { provide: ContextService, useValue: context },
      { provide: PrismaClient, useValue: prisma },
      { provide: PRISMA_CLIENT, useValue: prisma },
      { provide: RBAC_CONFIG, useValue: { permissions: MAIN_APP_PERMISSIONS, systemRoles: MAIN_APP_SYSTEM_ROLES } },
      { provide: PLUGIN_EVENT_BUS, useValue: eventBus },
      { provide: EventLogService, useValue: eventLog },
      { provide: OrganizationSsoRepository, useValue: { findLockGateInfo: vi.fn(async () => null) } },
      { provide: `LoggerService${OrganizationMembershipsService.name}`, useValue: logger },
      { provide: `LoggerService${OrganizationRolesService.name}`, useValue: logger },
    ],
  }).compile();

  const snapshot = () => JSON.stringify(store.members);
  return {
    members: moduleRef.get(OrganizationMembershipsService),
    roles: moduleRef.get(OrganizationRolesService),
    store,
    context,
    eventLog,
    eventBus,
    snapshot,
  };
}

const SERVICE_MEMBERSHIPS = ['m-su-member', 'm-su-owner'];

describe('members page and its endpoints leave service users out', () => {
  it('lists only the human member and counts only humans', async () => {
    const { members } = await harness();

    const result = await members.getOrganizationMemberships({ page: 1 });

    expect(result.data.map((entry) => entry.id)).toEqual(['m-human-owner']);
    expect(result.meta.totalItems).toBe(1);
  });

  it.each(SERVICE_MEMBERSHIPS)('answers 404 when reading %s by id', async (membershipId) => {
    const { members } = await harness();

    await expect(members.getOrganizationMembershipById(membershipId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it.each(SERVICE_MEMBERSHIPS)('answers 404 to removing %s and changes nothing', async (membershipId) => {
    const { members, snapshot, eventLog, eventBus } = await harness();
    const before = snapshot();

    await expect(members.removeOrganizationMembership(membershipId)).rejects.toBeInstanceOf(NotFoundException);

    expect(snapshot()).toBe(before);
    expect(eventLog.recordInTransaction).not.toHaveBeenCalled();
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  it.each(SERVICE_MEMBERSHIPS)(
    'answers 404 to the legacy role change on %s and changes nothing',
    async (membershipId) => {
      const { members, snapshot, eventLog } = await harness();
      const before = snapshot();

      await expect(
        members.updateOrganizationMembershipRole(membershipId, { role: OrganizationMembershipRole.Admin }),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(snapshot()).toBe(before);
      expect(eventLog.recordInTransaction).not.toHaveBeenCalled();
    },
  );

  it.each(SERVICE_MEMBERSHIPS)('answers 404 to assigning a role to %s and changes nothing', async (membershipId) => {
    const { roles, snapshot, eventLog } = await harness();
    const before = snapshot();

    await expect(roles.assignToMember(membershipId, 'role-reader')).rejects.toBeInstanceOf(NotFoundException);

    expect(snapshot()).toBe(before);
    expect(eventLog.recordInTransaction).not.toHaveBeenCalled();
  });

  it('answers 404 to granting owner access to a service user', async () => {
    const { roles, snapshot } = await harness();
    const before = snapshot();

    await expect(roles.grantOwnerAccess('m-su-member', 'role-owner')).rejects.toBeInstanceOf(NotFoundException);

    expect(snapshot()).toBe(before);
  });

  it('answers 404 to revoking a service user’s owner access', async () => {
    const { roles, snapshot } = await harness();
    const before = snapshot();

    await expect(roles.revokeOwnerAccess('m-su-owner', 'role-admin')).rejects.toBeInstanceOf(NotFoundException);

    expect(snapshot()).toBe(before);
  });

  it('answers 404 to transferring ownership to a service user and keeps the human owner', async () => {
    const { roles, snapshot } = await harness();
    const before = snapshot();

    await expect(
      roles.transferOwnership({
        sourceMemberId: 'm-human-owner',
        recipientMemberId: 'm-su-member',
        ownerRoleId: 'role-owner',
        sourceReplacementRoleId: 'role-admin',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(snapshot()).toBe(before);
  });

  it('answers 404 when a service user’s API key tries to remove its own membership', async () => {
    const { members, context, snapshot } = await harness();
    context.authType = AuthType.ApiKey;
    context.userId = 'su-member';
    context.permissions = new Set(systemPermissions('member'));
    const before = snapshot();

    await expect(members.removeOrganizationMembership('m-su-member')).rejects.toBeInstanceOf(NotFoundException);

    expect(snapshot()).toBe(before);
  });
});

describe('a service user holding Owner never counts as the remaining owner', () => {
  it('refuses to demote the only human owner through the owner flow', async () => {
    const { roles, snapshot } = await harness();
    const before = snapshot();

    await expect(roles.revokeOwnerAccess('m-human-owner', 'role-admin')).rejects.toBeInstanceOf(BadRequestException);

    expect(snapshot()).toBe(before);
  });

  it('demotes a human owner once another human owner remains', async () => {
    const { roles, store } = await harness();
    store.users.set('human-owner-2', {
      id: 'human-owner-2',
      email: 'human-owner-2@example.com',
      name: 'human-owner-2',
      image: null,
      kind: 'Human',
      banned: false,
      banExpires: null,
    });
    store.members.push({
      id: 'm-human-owner-2',
      userId: 'human-owner-2',
      organizationId: ORG_A,
      role: 'Member',
      assignedRoleId: 'role-owner',
      deletedAt: null,
      isDefaultOrg: null,
      createdAt: new Date('2026-11-01T00:00:00.000Z'),
    });

    await roles.revokeOwnerAccess('m-human-owner', 'role-admin');

    expect(store.members.find((member) => member.id === 'm-human-owner')?.assignedRoleId).toBe('role-admin');
  });
});

describe('a human owner changes only through the owner flow while a service user holds Owner', () => {
  it('refuses an ordinary removal of a human owner', async () => {
    const { members, snapshot } = await harness();
    const before = snapshot();

    await expect(members.removeOrganizationMembership('m-human-owner')).rejects.toBeInstanceOf(ForbiddenException);

    expect(snapshot()).toBe(before);
  });

  it('refuses an ordinary role change of a human owner through either endpoint', async () => {
    const { members, roles, snapshot } = await harness();
    const before = snapshot();

    await expect(
      members.updateOrganizationMembershipRole('m-human-owner', { role: OrganizationMembershipRole.Admin }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(roles.assignToMember('m-human-owner', 'role-admin')).rejects.toBeInstanceOf(ForbiddenException);

    expect(snapshot()).toBe(before);
  });
});
