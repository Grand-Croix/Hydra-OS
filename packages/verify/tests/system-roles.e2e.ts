// Proves: Owner, Admin and Member are shown locked with no edit or archive action, the API refuses to change them, and the permissions render.
// Setup: a fresh owner's new org, which has only the system roles.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  createTeam,
  openRolesPage,
  permissionCatalog,
  rolePermissions,
  signInToApp,
  statusOf,
  systemRole,
} from '../support/team.js';

const PERMISSION_KEY = /^[a-z-]+:[a-z-]+$/;
const PERMISSION_ACTION = /^[a-z-]+$/;

test('system roles are read-only and the permissions render', { timeout: 300_000 }, async ({ app, agent, screen }) => {
  const team = await createTeam('system-roles');
  const admin = await systemRole(team.owner.api, 'admin');
  const member = await systemRole(team.owner.api, 'member');
  const catalog = await permissionCatalog(team.owner.api);
  const roles = '/api/v1/organizations/roles';
  expect(await statusOf(team.owner.api, 'PATCH', `${roles}/${admin.id}`, { permissions: ['member:read'] })).toBe(403);
  expect(await statusOf(team.owner.api, 'DELETE', `${roles}/${admin.id}`)).toBe(403);

  await signInToApp(app, screen, team.owner.user.email, secrets.get('test-password'));
  await openRolesPage(app, screen);
  await agent.assert('The page lists Owner, Admin and Member as system roles, and no custom roles yet.');
  await expect(screen.getByRole('link', 'Clone')).toHaveCount(3);
  await expect(screen.getByRole('link', 'Edit')).toHaveCount(0);
  await expect(screen.getByRole('link', 'Archive')).toHaveCount(0);
  await app.open(`/organizations/roles/edit/${admin.id}`);
  await expect(screen.getByRole('heading', 'Cannot Edit System Role')).toBeVisible({ timeout: 30_000 });

  await openRolesPage(app, screen);
  await screen.getByRole('link', 'View All Permissions').tap();
  await expect(screen.getByRole('dialog', 'All Permissions').getByText(PERMISSION_KEY)).toHaveCount(catalog.length);

  await app.open(`/organizations/roles/create?cloneFrom=${member.id}`);
  await expect(screen.getByRole('checkbox', { name: PERMISSION_ACTION })).toHaveCount(catalog.length, {
    timeout: 30_000,
  });
  await expect(screen.getByRole('checkbox', { name: PERMISSION_ACTION, checked: true })).toHaveCount(
    rolePermissions(member).length,
  );
});
