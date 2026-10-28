// Proves: a custom role needs a valid slug and at least one permission, and a member given it holds exactly the permissions picked.
// Setup: a fresh owner's new org; the role is created in the UI and a fresh teammate is invited into it over the API.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  addTeammate,
  createTeam,
  findRole,
  freshRoleName,
  openRolesPage,
  permissionCheckbox,
  permissionsIn,
  signInToApp,
  slugOf,
  statusOf,
} from '../support/team.js';

test(
  'a custom role needs a permission and a valid slug, and grants exactly its permissions',
  { timeout: 360_000 },
  async ({ app, screen }) => {
    const team = await createTeam('custom-role');
    const name = freshRoleName('reader');
    const roles = '/api/v1/organizations/roles';
    expect(await statusOf(team.owner.api, 'POST', roles, { name, slug: slugOf(name), permissions: [] })).toBe(400);
    expect(
      await statusOf(team.owner.api, 'POST', roles, { name, slug: 'Not A Slug!', permissions: ['member:read'] }),
    ).toBe(400);

    await signInToApp(app, screen, team.owner.user.email, secrets.get('test-password'));
    await openRolesPage(app, screen);
    await screen.getByRole('link', 'Create Custom Role').tap();
    await screen.getByLabel('Role Name').fill(name);
    await screen.getByLabel('Slug').fill('Not A Slug!');
    await screen.getByRole('button', 'Create Role').tap();
    await expect(screen.getByText('Slug must be lowercase alphanumeric with hyphens')).toBeVisible();
    await expect(screen.getByText('Select at least one permission')).toBeVisible();

    await screen.getByLabel('Slug').fill(slugOf(name));
    await permissionCheckbox(screen, 'member', 'read').check();
    await permissionCheckbox(screen, 'event-log', 'access').check();
    await screen.getByRole('button', 'Create Role').tap();
    await expect(screen.getByText(name)).toBeVisible();

    const role = await findRole(team.owner.api, name);
    if (!role) throw new Error(`the role ${name} was not created`);
    const teammate = await addTeammate(team, role.id);
    expect(await permissionsIn(teammate.api, team.organization.id)).toEqual(['event-log:access', 'member:read']);
    expect(await statusOf(teammate.api, 'GET', '/api/v1/event-log')).toBe(200);
    expect(await statusOf(teammate.api, 'GET', '/api/v1/organizations/memberships')).toBe(200);
    expect(await statusOf(teammate.api, 'GET', '/api/v1/organizations/invitations')).toBe(403);
  },
);
