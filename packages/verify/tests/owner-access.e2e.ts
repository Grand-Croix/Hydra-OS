// Proves: an Admin can neither give anyone owner access nor change the Owner's role, while the Owner can grant owner access.
// Setup: a fresh owner's new org with an Admin and a Member who joined by invitation.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  addTeammate,
  chooseOption,
  createTeam,
  findMember,
  memberRow,
  openMembersPage,
  roleOptions,
  signInToApp,
  statusOf,
  systemRole,
} from '../support/team.js';

test('only an owner can grant owner access or change the owner role', { timeout: 420_000 }, async ({ app, screen }) => {
  const team = await createTeam('owner-access');
  const ownerRole = await systemRole(team.owner.api, 'owner');
  const memberRole = await systemRole(team.owner.api, 'member');
  const admin = await addTeammate(team, (await systemRole(team.owner.api, 'admin')).id);
  const member = await addTeammate(team, memberRole.id);
  const ownerMembership = await findMember(team.owner.api, team.owner.user.email);
  const memberMembership = await findMember(team.owner.api, member.user.email);
  const memberships = '/api/v1/organizations/memberships';
  const password = secrets.get('test-password');

  expect(
    await statusOf(admin.api, 'PATCH', `${memberships}/${memberMembership.id}/role-assignment`, {
      roleId: ownerRole.id,
    }),
  ).toBe(403);
  expect(
    await statusOf(admin.api, 'POST', `${memberships}/${memberMembership.id}/owner-access`, { roleId: ownerRole.id }),
  ).toBe(403);
  expect(
    await statusOf(admin.api, 'PATCH', `${memberships}/${ownerMembership.id}/role-assignment`, {
      roleId: memberRole.id,
    }),
  ).toBe(403);
  expect(
    await statusOf(admin.api, 'POST', `${memberships}/${ownerMembership.id}/owner-access/revoke`, {
      replacementRoleId: memberRole.id,
    }),
  ).toBe(403);

  await signInToApp(app, screen, admin.user.email, password);
  await openMembersPage(app, screen, team.owner.user.email);
  await expect(memberRow(screen, team.owner.user.email).getByRole('combobox')).toHaveCount(0);
  expect(await roleOptions(screen, memberRow(screen, member.user.email).getByRole('combobox'))).not.toContain('Owner');
  await screen.getByRole('button', `Actions for ${member.user.email}`).tap();
  await expect(screen.getByRole('menuitem', 'Remove Member')).toBeVisible();
  await expect(screen.getByRole('menuitem', 'Grant owner access')).toHaveCount(0);

  await app.clearState();
  await signInToApp(app, screen, team.owner.user.email, password);
  await openMembersPage(app, screen, member.user.email);
  await screen.getByRole('button', `Actions for ${member.user.email}`).tap();
  await screen.getByRole('menuitem', 'Grant owner access').tap();
  await chooseOption(screen, screen.getByRole('combobox', 'Owner role'), 'Owner');
  await screen.getByRole('button', 'Grant owner access').tap();
  await expect(memberRow(screen, member.user.email)).toContainText('Owner', { ignoreCase: true });
  expect((await findMember(team.owner.api, member.user.email)).role).toBe('Owner');
});
