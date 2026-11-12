import { NotFoundException } from '@nestjs/common';
import { OrganizationMembershipRole, type Prisma } from '@repo/database';
import { describe, expect, it, vi } from 'vitest';
import { SsoProvisioningService, type SsoProvisionUserData } from '../sso-provisioning.service';

const DATA: SsoProvisionUserData = {
  userId: 'user-1',
  email: '  New.User@Example.COM ',
  providerId: 'sso-org-1',
  organizationId: 'org-1',
  domain: 'example.com',
  claims: {},
};

const NORMALIZED_EMAIL = 'new.user@example.com';
const FULL_CATALOG_COUNT = 9;
const REMOVED_AT = new Date('2026-01-01T00:00:00Z');

interface RoleFixture {
  isOwnerCapable?: boolean;
  permissionCount?: number;
}

function build(
  opts: {
    member?: { id: string; assignedRoleId?: string } | null;
    removedMember?: { id: string } | null;
    txMember?: { id: string; assignedRoleId?: string; deletedAt?: Date | null } | null;
    invitation?: { id: string; assignedRoleId: string } | null;
    claimWins?: boolean;
    defaultRole?: { id: string } | null;
    user?: { firstName: string | null; lastName: string | null } | null;
    roleSyncConfig?: { claimName: string | null; mappings: { externalValue: string; internalRoleId: string }[] } | null;
    roles?: Record<string, RoleFixture | 'not-found'>;
    txMemberEmail?: string;
    bannedUser?: boolean;
  } = {},
) {
  const tx = {
    transaction: true,
    user: {
      findUnique: vi.fn().mockResolvedValue({ banned: opts.bannedUser ?? false, banExpires: null }),
    },
    member: {
      findUniqueOrThrow: vi
        .fn()
        .mockResolvedValue({ userId: 'user-1', user: { email: opts.txMemberEmail ?? 'existing-member@example.com' } }),
    },
  };
  const anyRow = opts.member
    ? { id: opts.member.id, deletedAt: null, assignedRoleId: opts.member.assignedRoleId ?? 'role-member' }
    : opts.removedMember
      ? { id: opts.removedMember.id, deletedAt: REMOVED_AT }
      : null;
  // Defaults the in-lock (tx) read to the same row the outer, pre-lock read saw — i.e. "no race" —
  // unless a test explicitly supplies `txMember` to simulate the membership changing under the lock.
  const txRow = !('txMember' in opts)
    ? anyRow
    : opts.txMember
      ? { deletedAt: null, ...opts.txMember }
      : (opts.txMember ?? null);
  const memberships = {
    findByUserIdAndOrganizationId: vi
      .fn()
      .mockImplementation((_userId: string, _organizationId: string, txArg?: Prisma.TransactionClient) =>
        Promise.resolve(txArg ? (opts.txMember ?? null) : (opts.member ?? null)),
      ),
    findByUserIdAndOrganizationIdIncludingRemoved: vi
      .fn()
      .mockImplementation((_userId: string, _organizationId: string, txArg?: Prisma.TransactionClient) =>
        Promise.resolve(txArg ? txRow : anyRow),
      ),
    requireSystemRoleId: vi.fn().mockImplementation(async () => {
      if (opts.defaultRole === null) throw new Error('Required active system role "member" is unavailable');
      return (opts.defaultRole ?? { id: 'role-member' }).id;
    }),
    create: vi.fn().mockResolvedValue({ id: 'member-1' }),
    updateAssignedRole: vi.fn().mockResolvedValue({ id: 'member-1' }),
  };
  const invitations = {
    findPendingByEmailAndOrganization: vi.fn().mockResolvedValue(opts.invitation ?? null),
    claimPendingAsAccepted: vi.fn().mockResolvedValue(opts.claimWins ?? true),
  };
  const ownerLockOrgs: string[] = [];
  const rolesById = opts.roles ?? {};
  const rbac = {
    getRoleById: vi.fn().mockImplementation(async (roleId: string) => {
      const fixture = rolesById[roleId];
      if (fixture === 'not-found') throw new NotFoundException('Role not found');
      const isOwnerCapable = fixture?.isOwnerCapable ?? false;
      const permissionCount = fixture?.permissionCount ?? (isOwnerCapable ? FULL_CATALOG_COUNT : 0);
      return {
        id: roleId,
        isOwnerCapable,
        rolePermissions: Array.from({ length: permissionCount }, (_, index) => ({
          permission: { resource: 'resource', action: `action-${index}` },
        })),
      };
    }),
    userIsBanned: vi.fn((user: { banned: boolean | null }) => user.banned === true),
    withOwnerLock: vi
      .fn()
      .mockImplementation((organizationId: string, action: (t: typeof tx) => Promise<unknown>) => {
        ownerLockOrgs.push(organizationId);
        return action(tx);
      }),
  };
  const prisma = {
    user: {
      findUnique: vi
        .fn()
        .mockResolvedValue(opts.user === undefined ? { firstName: 'Ada', lastName: 'Lovelace' } : opts.user),
    },
  };
  const eventBus = { emit: vi.fn(), on: vi.fn(() => () => {}), off: vi.fn() };
  const logger = { debug: vi.fn(), log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const roleMappings = {
    findRoleSyncConfig: vi.fn().mockResolvedValue(opts.roleSyncConfig ?? { claimName: null, mappings: [] }),
  };
  const ssoProviders = {
    recordRoleSyncDiagnostic: vi.fn().mockResolvedValue(undefined),
  };
  const eventLog = {
    recordInTransaction: vi.fn().mockResolvedValue(undefined),
  };
  const service = new SsoProvisioningService(
    prisma as never,
    rbac as never,
    memberships as never,
    invitations as never,
    eventBus as never,
    logger as never,
    roleMappings as never,
    ssoProviders as never,
    eventLog as never,
  );
  return {
    service,
    prisma,
    tx,
    memberships,
    invitations,
    rbac,
    eventBus,
    logger,
    roleMappings,
    ssoProviders,
    eventLog,
    ownerLockOrgs,
  };
}

/** Lets a fire-and-forget `.catch()` chain run before assertions inspect its effects. */
const flushMicrotasks = () => new Promise((resolve) => setImmediate(resolve));

const expectedEvent = {
  organizationId: 'org-1',
  userId: 'user-1',
  email: NORMALIZED_EMAIL,
  firstName: 'Ada',
  lastName: 'Lovelace',
  role: OrganizationMembershipRole.Member,
};

describe('SsoProvisioningService.provision', () => {
  it('no-ops without writes or events when a live membership already exists', async () => {
    const { service, memberships, invitations, eventBus } = build({ member: { id: 'member-1' } });

    await service.provision(DATA);

    expect(memberships.findByUserIdAndOrganizationIdIncludingRemoved).toHaveBeenCalledWith('user-1', 'org-1');
    expect(invitations.findPendingByEmailAndOrganization).not.toHaveBeenCalled();
    expect(memberships.create).not.toHaveBeenCalled();
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  it('claims a pending invitation once and creates the membership with its assigned role', async () => {
    const { service, memberships, invitations, rbac, eventBus, tx, ownerLockOrgs } = build({
      invitation: { id: 'inv-1', assignedRoleId: 'role-custom' },
    });

    await service.provision(DATA);

    expect(invitations.findPendingByEmailAndOrganization).toHaveBeenCalledWith(NORMALIZED_EMAIL, 'org-1');
    expect(ownerLockOrgs).toEqual(['org-1']);
    expect(rbac.getRoleById).toHaveBeenCalledWith('role-custom', 'org-1', tx);
    expect(invitations.claimPendingAsAccepted).toHaveBeenCalledTimes(1);
    expect(invitations.claimPendingAsAccepted).toHaveBeenCalledWith('inv-1', tx);
    expect(memberships.create).toHaveBeenCalledTimes(1);
    expect(memberships.create).toHaveBeenCalledWith(
      'org-1',
      'user-1',
      OrganizationMembershipRole.Member,
      'role-custom',
      tx,
    );
    expect(memberships.requireSystemRoleId).not.toHaveBeenCalled();
    expect(eventBus.emit).toHaveBeenCalledTimes(1);
    expect(eventBus.emit).toHaveBeenCalledWith('member.added', expectedEvent);
  });

  it('rejects the accept without claiming when the assigned role fails validation', async () => {
    const { service, rbac, memberships, invitations, eventBus } = build({
      invitation: { id: 'inv-1', assignedRoleId: 'role-custom' },
    });
    rbac.getRoleById.mockRejectedValue(new NotFoundException('Role not found'));

    await expect(service.provision(DATA)).rejects.toThrow('Role not found');
    expect(invitations.claimPendingAsAccepted).not.toHaveBeenCalled();
    expect(memberships.create).not.toHaveBeenCalled();
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  it('no-ops when the invitation claim loses the race and a membership already landed', async () => {
    const { service, memberships, eventBus } = build({
      invitation: { id: 'inv-1', assignedRoleId: 'role-custom' },
      claimWins: false,
      txMember: { id: 'member-1' },
    });

    await service.provision(DATA);

    expect(memberships.create).not.toHaveBeenCalled();
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  it('logs and continues without blocking sign-in when the invitation claim loses the race and no membership exists', async () => {
    const { service, memberships, eventBus, logger } = build({
      invitation: { id: 'inv-1', assignedRoleId: 'role-custom' },
      claimWins: false,
      txMember: null,
    });

    await expect(service.provision(DATA)).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('claimed concurrently'));
    expect(memberships.create).not.toHaveBeenCalled();
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  it('creates the domain-default membership under the owner lock when no invitation matches', async () => {
    const { service, memberships, eventBus, tx, ownerLockOrgs } = build({ invitation: null });

    await service.provision(DATA);

    expect(ownerLockOrgs).toEqual(['org-1']);
    expect(memberships.requireSystemRoleId).toHaveBeenCalledWith(OrganizationMembershipRole.Member);
    expect(memberships.create).toHaveBeenCalledTimes(1);
    expect(memberships.create).toHaveBeenCalledWith(
      'org-1',
      'user-1',
      OrganizationMembershipRole.Member,
      'role-member',
      tx,
    );
    expect(eventBus.emit).toHaveBeenCalledTimes(1);
    expect(eventBus.emit).toHaveBeenCalledWith('member.added', expectedEvent);
  });

  it('skips the domain-default write when a membership lands before the lock is acquired', async () => {
    const { service, memberships, eventBus } = build({ invitation: null, txMember: { id: 'member-1' } });

    await service.provision(DATA);

    expect(memberships.create).not.toHaveBeenCalled();
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  it('does not resurrect a membership an admin removed on the domain-default path', async () => {
    const { service, memberships, eventBus } = build({ invitation: null, removedMember: { id: 'member-1' } });

    await service.provision(DATA);

    expect(memberships.requireSystemRoleId).not.toHaveBeenCalled();
    expect(memberships.create).not.toHaveBeenCalled();
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  it('does not re-admit a removed member via a pending invitation and never reaches the invitation lookup', async () => {
    const { service, memberships, invitations, eventBus } = build({
      invitation: { id: 'inv-1', assignedRoleId: 'role-custom' },
      removedMember: { id: 'member-1' },
    });

    await service.provision(DATA);

    expect(invitations.findPendingByEmailAndOrganization).not.toHaveBeenCalled();
    expect(memberships.create).not.toHaveBeenCalled();
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  it('skips the domain-default path when the email domain does not match the provider domain', async () => {
    const { service, memberships, eventBus } = build({ invitation: null });

    await service.provision({ ...DATA, domain: 'other.example' });

    expect(memberships.requireSystemRoleId).not.toHaveBeenCalled();
    expect(memberships.create).not.toHaveBeenCalled();
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  it('accepts a pending invitation even when the email domain does not match the provider domain', async () => {
    const { service, memberships, eventBus } = build({ invitation: { id: 'inv-1', assignedRoleId: 'role-custom' } });

    await service.provision({ ...DATA, domain: 'other.example' });

    expect(memberships.create).toHaveBeenCalledTimes(1);
    expect(eventBus.emit).toHaveBeenCalledTimes(1);
  });

  it('defaults missing user name fields to empty strings in the member.added payload', async () => {
    const { service, eventBus } = build({ user: null });

    await service.provision(DATA);

    expect(eventBus.emit).toHaveBeenCalledWith('member.added', {
      ...expectedEvent,
      firstName: '',
      lastName: '',
    });
  });

  it('throws when the system member role is missing', async () => {
    const { service, memberships, eventBus } = build({ defaultRole: null });

    await expect(service.provision(DATA)).rejects.toThrow('system role "member" is unavailable');
    expect(memberships.create).not.toHaveBeenCalled();
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  it('propagates prisma errors without emitting', async () => {
    const { service, memberships, eventBus } = build();
    memberships.create.mockRejectedValue(new Error('db down'));

    await expect(service.provision(DATA)).rejects.toThrow('db down');
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  it('is idempotent across repeated logins', async () => {
    const { service, memberships, eventBus } = build({ invitation: null });

    await service.provision(DATA);
    memberships.findByUserIdAndOrganizationIdIncludingRemoved.mockResolvedValue({ id: 'member-1', deletedAt: null });
    await service.provision(DATA);

    expect(memberships.create).toHaveBeenCalledTimes(1);
    expect(eventBus.emit).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['invitation path', { invitation: { id: 'inv-1', assignedRoleId: 'role-custom' } }],
    ['domain-default path', { invitation: null }],
    [
      'concurrent-claim path',
      { invitation: { id: 'inv-1', assignedRoleId: 'role-custom' }, claimWins: false, txMember: { id: 'member-1' } },
    ],
  ])('ends with a live membership on the %s', async (_name, opts) => {
    const { service, memberships } = build(opts);

    await service.provision(DATA);

    const membershipWritten = memberships.create.mock.calls.length === 1;
    const membershipPreexisting = 'txMember' in opts && opts.txMember !== null;
    expect(membershipWritten || membershipPreexisting).toBe(true);
  });

  it('reads prisma directly only for the member.added user lookup', async () => {
    for (const opts of [{ invitation: { id: 'inv-1', assignedRoleId: 'role-custom' } }, { invitation: null }]) {
      const { service, prisma } = build(opts);
      await service.provision(DATA);
      expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);
    }
  });
});

describe('SsoProvisioningService.provision role-claim resolution', () => {
  it('resolves a new member via domain match to the role a claim value maps to', async () => {
    const { service, memberships, tx } = build({
      invitation: null,
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-admin': { permissionCount: 5 } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(memberships.create).toHaveBeenCalledWith(
      'org-1',
      'user-1',
      OrganizationMembershipRole.Member,
      'role-admin',
      tx,
    );
  });

  it('picks the highest-privilege role (by permission count) when several claim values map to different roles', async () => {
    const { service, memberships, tx } = build({
      invitation: null,
      roleSyncConfig: {
        claimName: 'roles',
        mappings: [
          { externalValue: 'Billing.Manager', internalRoleId: 'role-billing' },
          { externalValue: 'Admin', internalRoleId: 'role-admin' },
        ],
      },
      roles: {
        'role-billing': { permissionCount: 2 },
        'role-admin': { permissionCount: 8 },
      },
    });

    await service.provision({ ...DATA, claims: { roles: ['Billing.Manager', 'Admin'] } });

    expect(memberships.create).toHaveBeenCalledWith(
      'org-1',
      'user-1',
      OrganizationMembershipRole.Member,
      'role-admin',
      tx,
    );
  });

  it('falls back to the system Member default when the claim is present but nothing matches a mapping', async () => {
    const { service, memberships, tx } = build({
      invitation: null,
      roleSyncConfig: { claimName: 'roles', mappings: [] },
    });

    await service.provision({ ...DATA, claims: { roles: ['Unmapped-Value'] } });

    expect(memberships.create).toHaveBeenCalledWith(
      'org-1',
      'user-1',
      OrganizationMembershipRole.Member,
      'role-member',
      tx,
    );
  });

  it('falls back to the system Member default when no roles claim is configured at all', async () => {
    const { service, memberships, tx } = build({ invitation: null });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(memberships.create).toHaveBeenCalledWith(
      'org-1',
      'user-1',
      OrganizationMembershipRole.Member,
      'role-member',
      tx,
    );
  });

  it('creates a new member with a mapped owner-capable role', async () => {
    const { service, memberships, tx } = build({
      invitation: null,
      roleSyncConfig: {
        claimName: 'roles',
        mappings: [{ externalValue: 'Admin', internalRoleId: 'role-owner' }],
      },
      roles: { 'role-owner': { isOwnerCapable: true } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(memberships.create).toHaveBeenCalledWith(
      'org-1',
      'user-1',
      OrganizationMembershipRole.Member,
      'role-owner',
      tx,
    );
  });

  it('keeps an invitation-assigned role even when the IdP claim would map to a different role', async () => {
    const { service, memberships, roleMappings, tx } = build({
      invitation: { id: 'inv-1', assignedRoleId: 'role-custom' },
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-admin': {} },
    });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(memberships.create).toHaveBeenCalledWith(
      'org-1',
      'user-1',
      OrganizationMembershipRole.Member,
      'role-custom',
      tx,
    );
    expect(roleMappings.findRoleSyncConfig).not.toHaveBeenCalled();
  });

  it('re-syncs an existing member to the newly mapped role on next login', async () => {
    const { service, memberships, roleMappings, tx, ownerLockOrgs } = build({
      member: { id: 'member-1', assignedRoleId: 'role-old' },
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-admin': { permissionCount: 2 } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(memberships.updateAssignedRole).toHaveBeenCalledWith('member-1', 'role-admin', tx);
    // A pending role change must still take the owner-management lock, exactly as before.
    expect(ownerLockOrgs).toEqual(['org-1']);
    // Only the in-lock read can match the two-arg form, pinning that it goes through the held
    // transaction instead of opening a second pooled connection.
    expect(roleMappings.findRoleSyncConfig).toHaveBeenCalledWith('sso-org-1', tx);
  });

  it('is a no-op for an existing member when the mapped role equals their current role', async () => {
    const { service, memberships } = build({
      member: { id: 'member-1', assignedRoleId: 'role-admin' },
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-admin': { permissionCount: 2 } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(memberships.updateAssignedRole).not.toHaveBeenCalled();
  });

  it('re-reads the member inside the lock and refuses to overwrite an owner grant that landed between the outer read and the lock', async () => {
    const { service, memberships, rbac, logger, tx } = build({
      // Stale pre-lock snapshot: not owner-capable.
      member: { id: 'member-1', assignedRoleId: 'role-old' },
      // Fresh, in-lock read: an admin granted Owner access concurrently, under the same lock.
      txMember: { id: 'member-1', assignedRoleId: 'role-owner' },
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Member', internalRoleId: 'role-lesser' }] },
      roles: { 'role-old': {}, 'role-owner': { isOwnerCapable: true }, 'role-lesser': { permissionCount: 1 } },
    });

    await expect(service.provision({ ...DATA, claims: { roles: ['Member'] } })).resolves.toBeUndefined();

    // The guard must check the fresh (in-lock) role, not the stale pre-lock snapshot.
    expect(rbac.getRoleById).toHaveBeenCalledWith('role-owner', 'org-1', tx);
    expect(rbac.getRoleById).not.toHaveBeenCalledWith('role-old', 'org-1', tx);
    expect(memberships.updateAssignedRole).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('owner-capable'));
  });

  it('skips the sync and warns when the membership was removed under the lock between the outer read and the lock', async () => {
    const { service, memberships, logger } = build({
      member: { id: 'member-1', assignedRoleId: 'role-old' },
      txMember: null,
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-old': {}, 'role-admin': {} },
    });

    await expect(service.provision({ ...DATA, claims: { roles: ['Admin'] } })).resolves.toBeUndefined();

    expect(memberships.updateAssignedRole).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('no live membership under lock'));
  });

  it('skips the sync and warns when the membership was soft-removed (deletedAt set) under the lock, the realistic admin-removal race', async () => {
    const { service, memberships, eventLog, logger } = build({
      member: { id: 'member-1', assignedRoleId: 'role-old' },
      txMember: { id: 'member-1', assignedRoleId: 'role-old', deletedAt: REMOVED_AT },
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-old': {}, 'role-admin': {} },
    });

    await expect(service.provision({ ...DATA, claims: { roles: ['Admin'] } })).resolves.toBeUndefined();

    expect(memberships.updateAssignedRole).not.toHaveBeenCalled();
    expect(eventLog.recordInTransaction).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('no live membership under lock'));
  });

  it('promotes an existing member to a mapped owner-capable role', async () => {
    const { service, memberships, eventLog, tx, ownerLockOrgs } = build({
      member: { id: 'member-1', assignedRoleId: 'role-old' },
      txMemberEmail: 'existing-member@acme.test',
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-owner' }] },
      roles: { 'role-old': {}, 'role-owner': { isOwnerCapable: true } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(memberships.updateAssignedRole).toHaveBeenCalledWith('member-1', 'role-owner', tx);
    expect(ownerLockOrgs).toEqual(['org-1']);
    expect(eventLog.recordInTransaction).toHaveBeenCalledTimes(1);
    expect(eventLog.recordInTransaction).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actionKey: 'member.role-changed',
        actorType: 'SYSTEM',
        targetId: 'member-1',
        metadata: { userId: 'user-1', assignedRoleId: 'role-owner', ssoProviderId: 'sso-org-1' },
      }),
    );
  });

  it('prefers a mapped owner-capable role over a non-owner role when a new member presents both claims', async () => {
    const { service, memberships, ssoProviders, tx } = build({
      invitation: null,
      roleSyncConfig: {
        claimName: 'roles',
        mappings: [
          { externalValue: 'Developer', internalRoleId: 'role-dev' },
          { externalValue: 'Owner', internalRoleId: 'role-owner' },
        ],
      },
      roles: { 'role-dev': { permissionCount: 5 }, 'role-owner': { isOwnerCapable: true } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Developer', 'Owner'] } });

    expect(memberships.create).toHaveBeenCalledWith(
      'org-1',
      'user-1',
      OrganizationMembershipRole.Member,
      'role-owner',
      tx,
    );
    expect(ssoProviders.recordRoleSyncDiagnostic).toHaveBeenCalledWith(
      'sso-org-1',
      expect.objectContaining({ resolvedRoleId: 'role-owner', claimValue: 'Owner' }),
    );
  });

  it('promotes an existing member to the owner-capable role when claims map to both it and a non-owner role', async () => {
    const { service, memberships } = build({
      member: { id: 'member-1', assignedRoleId: 'role-old' },
      roleSyncConfig: {
        claimName: 'roles',
        mappings: [
          { externalValue: 'Developer', internalRoleId: 'role-dev' },
          { externalValue: 'Owner', internalRoleId: 'role-owner' },
        ],
      },
      roles: { 'role-old': {}, 'role-dev': { permissionCount: 5 }, 'role-owner': { isOwnerCapable: true } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Developer', 'Owner'] } });

    expect(memberships.updateAssignedRole).toHaveBeenCalledWith('member-1', 'role-owner', expect.anything());
  });

  it('falls back to the default role instead of an owner-capable mapped role for a banned new user', async () => {
    const { service, memberships, logger, tx } = build({
      invitation: null,
      bannedUser: true,
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-owner' }] },
      roles: { 'role-owner': { isOwnerCapable: true } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(memberships.create).toHaveBeenCalledWith(
      'org-1',
      'user-1',
      OrganizationMembershipRole.Member,
      'role-member',
      tx,
    );
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('banned'));
  });

  it('applies the next-best mapped role to a banned new user whose claims also map to an owner-capable role', async () => {
    const { service, memberships, ssoProviders, tx } = build({
      invitation: null,
      bannedUser: true,
      roleSyncConfig: {
        claimName: 'roles',
        mappings: [
          { externalValue: 'Developer', internalRoleId: 'role-dev' },
          { externalValue: 'Owner', internalRoleId: 'role-owner' },
        ],
      },
      roles: { 'role-dev': { permissionCount: 5 }, 'role-owner': { isOwnerCapable: true } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Developer', 'Owner'] } });

    expect(memberships.create).toHaveBeenCalledWith('org-1', 'user-1', OrganizationMembershipRole.Member, 'role-dev', tx);
    expect(ssoProviders.recordRoleSyncDiagnostic).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ resolvedRoleId: 'role-dev' }),
    );
  });

  it('does not promote a banned existing member to an owner-capable mapped role', async () => {
    const { service, memberships, eventLog } = build({
      member: { id: 'member-1', assignedRoleId: 'role-old' },
      bannedUser: true,
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-owner' }] },
      roles: { 'role-old': {}, 'role-owner': { isOwnerCapable: true } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(memberships.updateAssignedRole).not.toHaveBeenCalled();
    expect(eventLog.recordInTransaction).not.toHaveBeenCalled();
  });

  it('never syncs the role of an existing owner-capable member, even when the claim resolves to a lesser role, and sign-in still succeeds', async () => {
    const { service, memberships, rbac, roleMappings, logger, tx } = build({
      member: { id: 'member-1', assignedRoleId: 'role-owner' },
      roleSyncConfig: {
        claimName: 'roles',
        mappings: [{ externalValue: 'Member', internalRoleId: 'role-lesser' }],
      },
      roles: {
        'role-owner': { isOwnerCapable: true },
        'role-lesser': { permissionCount: 1 },
      },
    });

    await expect(service.provision({ ...DATA, claims: { roles: ['Member'] } })).resolves.toBeUndefined();

    expect(rbac.getRoleById).toHaveBeenCalledWith('role-owner', 'org-1', tx);
    // Only the pre-lock pre-check; the in-lock owner-capable check short-circuits before resolveMappedRoleId.
    expect(roleMappings.findRoleSyncConfig).toHaveBeenCalledTimes(1);
    expect(memberships.updateAssignedRole).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('owner-capable'));
  });

  it('leaves an existing member untouched when no roles claim is configured, and never acquires the owner-management lock', async () => {
    const { service, memberships, ownerLockOrgs } = build({ member: { id: 'member-1', assignedRoleId: 'role-old' } });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(memberships.updateAssignedRole).not.toHaveBeenCalled();
    expect(ownerLockOrgs).toEqual([]);
  });

  it('leaves an existing member untouched and never acquires the lock when the claim is present but matches no mapping', async () => {
    const { service, memberships, ownerLockOrgs } = build({
      member: { id: 'member-1', assignedRoleId: 'role-old' },
      roleSyncConfig: { claimName: 'roles', mappings: [] },
    });

    await service.provision({ ...DATA, claims: { roles: ['Unmapped-Value'] } });

    expect(memberships.updateAssignedRole).not.toHaveBeenCalled();
    expect(ownerLockOrgs).toEqual([]);
  });

  it('skips the re-sync and logs a structured warning, without throwing, when the member’s current role is archived or off the catalog', async () => {
    const { service, memberships, logger } = build({
      member: { id: 'member-1', assignedRoleId: 'role-missing' },
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-missing': 'not-found', 'role-admin': { permissionCount: 2 } },
    });

    await expect(service.provision({ ...DATA, claims: { roles: ['Admin'] } })).resolves.toBeUndefined();

    expect(memberships.updateAssignedRole).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('skipped member with an unavailable current role'),
    );
  });

  it('ignores a mapping that points at a role no longer visible in the catalog, without failing the login', async () => {
    const { service, memberships, tx } = build({
      invitation: null,
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-gone' }] },
      roles: { 'role-gone': 'not-found' },
    });

    await expect(service.provision({ ...DATA, claims: { roles: ['Admin'] } })).resolves.toBeUndefined();

    expect(memberships.create).toHaveBeenCalledWith(
      'org-1',
      'user-1',
      OrganizationMembershipRole.Member,
      'role-member',
      tx,
    );
  });

  it('tolerates a single-string claim value, not only an array', async () => {
    const { service, memberships, tx } = build({
      invitation: null,
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-admin': {} },
    });

    await service.provision({ ...DATA, claims: { roles: 'Admin' } });

    expect(memberships.create).toHaveBeenCalledWith(
      'org-1',
      'user-1',
      OrganizationMembershipRole.Member,
      'role-admin',
      tx,
    );
  });
});

describe('SsoProvisioningService role-sync diagnostic write', () => {
  it('records the diagnostic on the provider when a new member is auto-provisioned via a resolved claim', async () => {
    const { service, ssoProviders } = build({
      invitation: null,
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-admin': { permissionCount: 5 } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(ssoProviders.recordRoleSyncDiagnostic).toHaveBeenCalledTimes(1);
    expect(ssoProviders.recordRoleSyncDiagnostic).toHaveBeenCalledWith('sso-org-1', {
      claimValue: 'Admin',
      resolvedRoleId: 'role-admin',
      verifiedAt: expect.any(Date),
    });
  });

  it('records the diagnostic when an existing member is re-synced to a newly mapped role', async () => {
    const { service, ssoProviders } = build({
      member: { id: 'member-1', assignedRoleId: 'role-old' },
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-admin': { permissionCount: 2 } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(ssoProviders.recordRoleSyncDiagnostic).toHaveBeenCalledWith('sso-org-1', {
      claimValue: 'Admin',
      resolvedRoleId: 'role-admin',
      verifiedAt: expect.any(Date),
    });
  });

  it('records the diagnostic even when an existing member is already on the mapped role (resolution still succeeded)', async () => {
    const { service, ssoProviders } = build({
      member: { id: 'member-1', assignedRoleId: 'role-admin' },
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-admin': { permissionCount: 2 } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(ssoProviders.recordRoleSyncDiagnostic).toHaveBeenCalledWith('sso-org-1', {
      claimValue: 'Admin',
      resolvedRoleId: 'role-admin',
      verifiedAt: expect.any(Date),
    });
  });

  it('does not record the diagnostic when no roles claim is configured at all', async () => {
    const { service, ssoProviders } = build({ invitation: null });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(ssoProviders.recordRoleSyncDiagnostic).not.toHaveBeenCalled();
  });

  it('does not record the diagnostic when the claim is present but matches no mapping', async () => {
    const { service, ssoProviders } = build({
      invitation: null,
      roleSyncConfig: { claimName: 'roles', mappings: [] },
    });

    await service.provision({ ...DATA, claims: { roles: ['Unmapped-Value'] } });

    expect(ssoProviders.recordRoleSyncDiagnostic).not.toHaveBeenCalled();
  });

  it('records the diagnostic when a candidate resolves to an owner-capable role', async () => {
    const { service, ssoProviders } = build({
      invitation: null,
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-owner' }] },
      roles: { 'role-owner': { isOwnerCapable: true } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(ssoProviders.recordRoleSyncDiagnostic).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ resolvedRoleId: 'role-owner' }),
    );
  });

  it('does not record the diagnostic when the existing member is owner-capable and re-sync is skipped entirely', async () => {
    const { service, ssoProviders, roleMappings } = build({
      member: { id: 'member-1', assignedRoleId: 'role-owner' },
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Member', internalRoleId: 'role-lesser' }] },
      roles: { 'role-owner': { isOwnerCapable: true }, 'role-lesser': { permissionCount: 1 } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Member'] } });

    // The pre-lock eligibility pre-check still reads the config once to decide whether to take the
    // lock at all (the claim does map to a candidate); resolveMappedRoleId itself is never reached.
    expect(roleMappings.findRoleSyncConfig).toHaveBeenCalledTimes(1);
    expect(ssoProviders.recordRoleSyncDiagnostic).not.toHaveBeenCalled();
  });

  it('records the claim value the IdP actually presented, not an arbitrary mapping row sharing the same resolved role', async () => {
    const { service, ssoProviders } = build({
      invitation: null,
      roleSyncConfig: {
        claimName: 'roles',
        mappings: [
          { externalValue: 'Admin', internalRoleId: 'role-admin' },
          { externalValue: 'Superuser', internalRoleId: 'role-admin' },
        ],
      },
      roles: { 'role-admin': { permissionCount: 5 } },
    });

    // Only 'Superuser' is presented; a reverse `mappings.find` lookup would wrongly pick 'Admin' (first in the array).
    await service.provision({ ...DATA, claims: { roles: ['Superuser'] } });

    expect(ssoProviders.recordRoleSyncDiagnostic).toHaveBeenCalledWith('sso-org-1', {
      claimValue: 'Superuser',
      resolvedRoleId: 'role-admin',
      verifiedAt: expect.any(Date),
    });
  });

  it('never fails or blocks sign-in when the diagnostic write itself fails', async () => {
    const { service, ssoProviders, memberships, logger } = build({
      invitation: null,
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-admin': { permissionCount: 5 } },
    });
    ssoProviders.recordRoleSyncDiagnostic.mockRejectedValue(new Error('db unavailable'));

    await expect(service.provision({ ...DATA, claims: { roles: ['Admin'] } })).resolves.toBeUndefined();
    expect(memberships.create).toHaveBeenCalledWith(
      'org-1',
      'user-1',
      OrganizationMembershipRole.Member,
      'role-admin',
      expect.anything(),
    );

    await flushMicrotasks();
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('db unavailable'));
  });
});

describe('SsoProvisioningService role-sync event log', () => {
  it('writes exactly one member.role-changed event log row, inside the sync transaction, when a role re-sync applies', async () => {
    const { service, eventLog, tx } = build({
      member: { id: 'member-1', assignedRoleId: 'role-old' },
      txMemberEmail: 'existing-member@acme.test',
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-old': {}, 'role-admin': { permissionCount: 2 } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(eventLog.recordInTransaction).toHaveBeenCalledTimes(1);
    expect(eventLog.recordInTransaction).toHaveBeenCalledWith(tx, {
      organizationId: 'org-1',
      tier: 'EVIDENCE',
      durability: 'ATOMIC',
      resource: 'member',
      action: 'role-changed',
      actionKey: 'member.role-changed',
      actorType: 'SYSTEM',
      actorId: null,
      actorLabel: null,
      targetId: 'member-1',
      targetLabel: 'existing-member@acme.test',
      outcome: 'SUCCEEDED',
      requestId: null,
      metadata: { userId: 'user-1', assignedRoleId: 'role-admin', ssoProviderId: 'sso-org-1' },
    });
  });

  it('writes no event log row when the re-sync is a no-op (mapped role equals the current role)', async () => {
    const { service, eventLog } = build({
      member: { id: 'member-1', assignedRoleId: 'role-admin' },
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-admin': { permissionCount: 2 } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(eventLog.recordInTransaction).not.toHaveBeenCalled();
  });

  it('writes a member.role-changed event log row for a new member provisioned via domain match with a mapped role', async () => {
    const { service, eventLog, tx } = build({
      invitation: null,
      txMemberEmail: 'new.user@example.com',
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-admin': { permissionCount: 5 } },
    });

    await service.provision({ ...DATA, claims: { roles: ['Admin'] } });

    expect(eventLog.recordInTransaction).toHaveBeenCalledTimes(1);
    expect(eventLog.recordInTransaction).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actionKey: 'member.role-changed',
        actorType: 'SYSTEM',
        targetId: 'member-1',
        metadata: { userId: 'user-1', assignedRoleId: 'role-admin', ssoProviderId: 'sso-org-1', initialGrant: true },
      }),
    );
  });

  it('writes no event log row for a domain-match member with no mapped role or for an invitation acceptance', async () => {
    const domainMatch = build({ invitation: null });
    await domainMatch.service.provision(DATA);
    expect(domainMatch.eventLog.recordInTransaction).not.toHaveBeenCalled();

    const invited = build({
      invitation: { id: 'inv-1', assignedRoleId: 'role-custom' },
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-admin': { permissionCount: 5 } },
    });
    await invited.service.provision({ ...DATA, claims: { roles: ['Admin'] } });
    expect(invited.eventLog.recordInTransaction).not.toHaveBeenCalled();
  });

  it('rolls back the role update when the event log write fails, keeping the role change and the audit row atomic', async () => {
    const { service, memberships, eventLog } = build({
      member: { id: 'member-1', assignedRoleId: 'role-old' },
      roleSyncConfig: { claimName: 'roles', mappings: [{ externalValue: 'Admin', internalRoleId: 'role-admin' }] },
      roles: { 'role-old': {}, 'role-admin': { permissionCount: 2 } },
    });
    eventLog.recordInTransaction.mockRejectedValue(new Error('event log unavailable'));

    // withOwnerLock in this fixture runs the callback directly (no real Prisma transaction), so a
    // thrown error here propagates out of provision() exactly as a real transaction rollback would.
    await expect(service.provision({ ...DATA, claims: { roles: ['Admin'] } })).rejects.toThrow(
      'event log unavailable',
    );
    expect(memberships.updateAssignedRole).toHaveBeenCalledWith('member-1', 'role-admin', expect.anything());
  });
});
