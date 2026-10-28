// Proves: editing a custom role's permissions changes what its members can do, and an archived role is gone from the role pickers.
// Setup: a fresh owner's new org with a member:read-only custom role and a teammate in it, moved to Member before archiving.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  addTeammate,
  assignRole,
  createCustomRole,
  createTeam,
  findMember,
  listRoles,
  memberRow,
  openMembersPage,
  openRolesPage,
  permissionCheckbox,
  roleOptions,
  signInToApp,
  statusOf,
  systemRole,
} from '../support/team.js';

test(
  'editing a custom role changes what its members can do, and archiving removes it from the picker',
  { timeout: 420_000 },
  async ({ app, screen }) => {
    const team = await createTeam('edit-role');
    const role = await createCustomRole(team.owner.api, 'editor', ['member:read']);
    const teammate = await addTeammate(team, role.id);
    expect(await statusOf(teammate.api, 'GET', '/api/v1/event-log')).toBe(403);

    await signInToApp(app, screen, team.owner.user.email, secrets.get('test-password'));
    await openRolesPage(app, screen);
    await screen.getByRole('link', 'Edit').tap();
    await permissionCheckbox(screen, 'event-log', 'access').check();
    await screen.getByRole('button', 'Save Changes').tap();
    await expect(screen.getByText(`Role "${role.name}" updated`)).toBeVisible();
    expect(await statusOf(teammate.api, 'GET', '/api/v1/event-log')).toBe(200);

    const membership = await findMember(team.owner.api, teammate.user.email);
    await assignRole(team.owner.api, membership.id, (await systemRole(team.owner.api, 'member')).id);
    await openRolesPage(app, screen);
    await screen.getByRole('link', 'Archive').tap();
    await screen.getByRole('alertdialog').getByRole('button', 'Archive Role').tap();
    await expect(screen.getByText(`Role "${role.name}" archived`)).toBeVisible();
    expect((await listRoles(team.owner.api)).map((listed) => listed.id)).not.toContain(role.id);

    await app.open('/organizations/members/invite');
    const inviteOptions = await roleOptions(screen, screen.getByRole('combobox', 'Role'));
    expect(inviteOptions).toContain('Member');
    expect(inviteOptions).not.toContain(role.name);
    await openMembersPage(app, screen, teammate.user.email);
    expect(await roleOptions(screen, memberRow(screen, teammate.user.email).getByRole('combobox'))).not.toContain(
      role.name,
    );
  },
);
