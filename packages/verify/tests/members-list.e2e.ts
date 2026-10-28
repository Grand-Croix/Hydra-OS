// Proves: the members list shows everyone in the org, each with the role they hold.
// Setup: a fresh owner's new org with an Admin, a Member and a custom-role teammate who joined by invitation.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  addTeammate,
  createCustomRole,
  createTeam,
  memberRow,
  openMembersPage,
  signInToApp,
  systemRole,
} from '../support/team.js';

test('the members list shows everyone in the org with their role', { timeout: 300_000 }, async ({ app, screen }) => {
  const team = await createTeam('members');
  const auditor = await createCustomRole(team.owner.api, 'auditor', ['member:read', 'event-log:access']);
  const admin = await addTeammate(team, (await systemRole(team.owner.api, 'admin')).id);
  const member = await addTeammate(team, (await systemRole(team.owner.api, 'member')).id);
  const custom = await addTeammate(team, auditor.id);

  await signInToApp(app, screen, team.owner.user.email, secrets.get('test-password'));
  await openMembersPage(app, screen, team.owner.user.email);
  await expect(memberRow(screen, team.owner.user.email)).toContainText('Owner', { ignoreCase: true });
  await expect(memberRow(screen, admin.user.email)).toContainText('Admin', { ignoreCase: true });
  await expect(memberRow(screen, member.user.email)).toContainText('Member', { ignoreCase: true });
  await expect(memberRow(screen, custom.user.email)).toContainText(auditor.name, { ignoreCase: true });
  await expect(memberRow(screen, '@brokkr.local')).toHaveCount(4);
});
