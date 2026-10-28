// Proves: removing a member cuts off the session they already hold, and signing in again no longer reaches the org.
// Setup: a fresh owner's new org with a Member who joined by invitation; the member's API session predates the removal.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import {
  addTeammate,
  createTeam,
  memberRow,
  openMembersPage,
  signInToApp,
  statusOf,
  systemRole,
} from '../support/team.js';

test('removing a member revokes their access immediately', { timeout: 300_000 }, async ({ app, screen, browser }) => {
  const team = await createTeam('removal');
  const member = await addTeammate(team, (await systemRole(team.owner.api, 'member')).id);
  const password = secrets.get('test-password');
  expect(await statusOf(member.api, 'GET', '/api/v1/organizations/memberships')).toBe(200);

  await signInToApp(app, screen, team.owner.user.email, password);
  await openMembersPage(app, screen, member.user.email);
  await screen.getByRole('button', `Actions for ${member.user.email}`).tap();
  await screen.getByRole('menuitem', 'Remove Member').tap();
  await screen.getByRole('alertdialog').getByRole('button', 'Remove Member').tap();
  await expect(screen.getByRole('alertdialog')).toHaveCount(0);
  await expect(memberRow(screen, team.owner.user.email)).toBeVisible();
  await expect(memberRow(screen, member.user.email)).toHaveCount(0);
  expect(await statusOf(member.api, 'GET', '/api/v1/organizations/memberships')).toBe(401);

  await app.clearState();
  await signIn(app, screen, member.user.email, password);
  await expect(browser).toHaveURL(/\/onboarding\/organization/, { timeout: 30_000 });
});
