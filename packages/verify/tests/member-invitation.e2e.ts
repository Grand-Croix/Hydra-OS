// Proves: inviting by email sends an invitation, and accepting it from the emailed link adds the invitee with the chosen role.
// Setup: a fresh owner's new org invites a fresh user who has no organization; the email is read from mailpit.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createUser, latestInvitationPath, submitLogin } from '../support/auth.js';
import { expectActiveOrganization } from '../support/organizations.js';
import { chooseOption, createTeam, findMember, memberRow, openMembersPage, signInToApp } from '../support/team.js';

test(
  'an emailed invitation adds the invitee with the chosen role',
  { timeout: 360_000 },
  async ({ app, agent, screen }) => {
    const team = await createTeam('invite');
    const { user: invitee } = await createUser();
    const password = secrets.get('test-password');

    await signInToApp(app, screen, team.owner.user.email, password);
    await openMembersPage(app, screen, team.owner.user.email);
    await screen.getByRole('link', 'Invite Member').tap();
    await screen.getByLabel('Email').fill(invitee.email);
    await chooseOption(screen, screen.getByRole('combobox', 'Role'), 'Admin');
    await screen.getByRole('button', 'Send Invitation').tap();
    await expect(memberRow(screen, invitee.email)).toContainText('Admin');

    const invitationPath = await latestInvitationPath(invitee.email);
    await app.clearState();
    await app.open(invitationPath);
    await submitLogin(screen, invitee.email, password);
    await expect(screen.getByRole('button', 'Accept')).toBeVisible({ timeout: 30_000 });
    await agent.assert(`The page shows a pending invitation to join ${team.organization.name}.`);
    await screen.getByRole('button', 'Accept').tap();
    await expectActiveOrganization(screen, team.organization.name);
    expect((await findMember(team.owner.api, invitee.email)).role).toBe('Admin');
  },
);
