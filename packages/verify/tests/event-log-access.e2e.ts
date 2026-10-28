// Proves: the Event Log tab and page appear only for a role with event-log:access, and the event log API follows the same rule.
// Setup: a fresh owner's new org with a Member who is then moved to a custom role holding Member's permissions plus event-log:access.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  addTeammate,
  assignRole,
  createCustomRole,
  createTeam,
  findMember,
  openMembersPage,
  rolePermissions,
  signInToApp,
  statusOf,
  systemRole,
} from '../support/team.js';

const DENIED = "You do not have permission to view this organization's event log.";

test('the event log only shows for roles with event-log access', { timeout: 300_000 }, async ({ app, screen }) => {
  const team = await createTeam('event-log');
  const memberRole = await systemRole(team.owner.api, 'member');
  const teammate = await addTeammate(team, memberRole.id);
  const auditor = await createCustomRole(team.owner.api, 'auditor', [
    ...rolePermissions(memberRole),
    'event-log:access',
  ]);

  await signInToApp(app, screen, teammate.user.email, secrets.get('test-password'));
  await openMembersPage(app, screen, teammate.user.email);
  await expect(screen.getByRole('tab', 'Members')).toBeVisible();
  await expect(screen.getByRole('tab', 'Event Log')).toHaveCount(0);
  await app.open('/organizations/event-log');
  await expect(screen.getByText(DENIED)).toBeVisible({ timeout: 30_000 });
  expect(await statusOf(teammate.api, 'GET', '/api/v1/event-log')).toBe(403);

  await assignRole(team.owner.api, (await findMember(team.owner.api, teammate.user.email)).id, auditor.id);
  await openMembersPage(app, screen, teammate.user.email);
  await screen.getByRole('tab', 'Event Log').tap();
  await expect(screen.getByRole('table')).toBeVisible({ timeout: 30_000 });
  await expect(screen.getByText(DENIED)).toHaveCount(0);
  expect(await statusOf(teammate.api, 'GET', '/api/v1/event-log')).toBe(200);
});
