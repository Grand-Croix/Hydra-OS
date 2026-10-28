// Proves: a role picked on the members list applies to the member's very next request, in both directions.
// Setup: a fresh owner's new org with a Member who joined by invitation and keeps one API session throughout.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  addTeammate,
  chooseOption,
  createTeam,
  memberRow,
  openMembersPage,
  signInToApp,
  statusOf,
  systemRole,
} from '../support/team.js';

test('changing a member role takes effect on their next request', { timeout: 300_000 }, async ({ app, screen }) => {
  const team = await createTeam('role-change');
  const member = await addTeammate(team, (await systemRole(team.owner.api, 'member')).id);
  expect(await statusOf(member.api, 'GET', '/api/v1/event-log')).toBe(403);

  await signInToApp(app, screen, team.owner.user.email, secrets.get('test-password'));
  await openMembersPage(app, screen, member.user.email);
  await chooseOption(screen, memberRow(screen, member.user.email).getByRole('combobox'), 'Admin');
  await expect(screen.getByText('Role updated to Admin')).toBeVisible();
  expect(await statusOf(member.api, 'GET', '/api/v1/event-log')).toBe(200);

  await chooseOption(screen, memberRow(screen, member.user.email).getByRole('combobox'), 'Member');
  await expect(screen.getByText('Role updated to Member')).toBeVisible();
  expect(await statusOf(member.api, 'GET', '/api/v1/event-log')).toBe(403);
});
