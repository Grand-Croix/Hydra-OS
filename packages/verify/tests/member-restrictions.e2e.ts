// Proves: a Member sees no invite, role-change, remove or role-management actions, and the API refuses each with 403.
// Setup: a fresh owner's new org with a Member who joined by invitation.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { freshEmail } from '../support/auth.js';
import {
  addTeammate,
  createTeam,
  findMember,
  freshRoleName,
  openMembersPage,
  openRolesPage,
  signInToApp,
  slugOf,
  statusOf,
  systemRole,
} from '../support/team.js';

test(
  'a member sees no management actions and the api refuses them',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    const team = await createTeam('member-limits');
    const memberRole = await systemRole(team.owner.api, 'member');
    const member = await addTeammate(team, memberRole.id);
    const owner = await findMember(member.api, team.owner.user.email);

    await signInToApp(app, screen, member.user.email, secrets.get('test-password'));
    await openMembersPage(app, screen, team.owner.user.email);
    await expect(screen.getByRole('link', 'Invite Member')).toHaveCount(0);
    await expect(screen.getByRole('combobox', 'Role')).toHaveCount(0);
    await expect(screen.getByRole('button', /^Actions for /)).toHaveCount(0);
    await openRolesPage(app, screen);
    await expect(screen.getByRole('link', 'Create Custom Role')).toHaveCount(0);
    await expect(screen.getByRole('link', 'Clone')).toHaveCount(0);
    await agent.assert('The roles page lists the roles but offers no way to create, clone, edit or archive one.');

    const memberships = '/api/v1/organizations/memberships';
    const name = freshRoleName('blocked');
    expect(
      await statusOf(member.api, 'POST', '/api/v1/organizations/invitations', {
        email: freshEmail('invitee'),
        roleId: memberRole.id,
      }),
    ).toBe(403);
    expect(
      await statusOf(member.api, 'PATCH', `${memberships}/${owner.id}/role-assignment`, { roleId: memberRole.id }),
    ).toBe(403);
    expect(await statusOf(member.api, 'DELETE', `${memberships}/${owner.id}`)).toBe(403);
    expect(
      await statusOf(member.api, 'POST', '/api/v1/organizations/roles', {
        name,
        slug: slugOf(name),
        permissions: ['member:read'],
      }),
    ).toBe(403);
  },
);
