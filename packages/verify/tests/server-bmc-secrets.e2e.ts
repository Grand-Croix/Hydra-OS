// Proves: an operator Owner's new BMC secret version becomes current, keeps the old one in history and lands in the audit timeline, while a Member can't open secrets.
// Setup: a SQL-seeded server in the enrolled sim zone; a fresh user who joins the supplier org as a Member, removed afterwards.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createUser, signIn } from '../support/auth.js';
import { expectAppShell, ownerApi, setActiveOrganization, withSupplierMembership } from '../support/organizations.js';
import { NETWORKED_SERVER, openServerTab, secretVersions, signInAsOwner, withServer } from '../support/servers.js';

test(
  'a new bmc secret version becomes current and the old one stays in history',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withServer({ label: 'secrets' }, async (server) => {
      await signInAsOwner(app, screen);
      await openServerTab(app, screen, server.id, 'bmc-secrets');
      await expect(screen.getByText('No credentials stored yet.')).toBeVisible({ timeout: 30_000 });
      for (const user of ['verify-admin', 'verify-rotated']) {
        await screen.getByRole('button', 'Create new version').tap();
        await screen.getByLabel('Username').fill(user);
        await screen.getByLabel('Password').fill(`${user}-password`);
        await screen.getByRole('button', 'Save new version').tap();
        await expect(screen.getByLabel('Username')).toHaveCount(0, { timeout: 30_000 });
      }

      const versions = await secretVersions(await ownerApi(), server.id);
      expect(versions.map((version) => version.version).sort()).toEqual([1, 2]);
      const picker = screen.getByRole('combobox', 'Secret version');
      await expect(picker).toContainText('Version 2 (current)');
      await expect(screen.getByText(/^Version 2 created/)).toBeVisible();
      await picker.tap();
      await screen.getByRole('option', 'Version 1').tap();
      await expect(picker).toContainText('Version 1');
      await expect(screen.getByText(/^Version 1 created/)).toBeVisible();
      const audit = screen.getByRole('row');
      await expect(audit.filter({ hasText: 'WRITE' }).filter({ hasText: 'v1' })).toHaveCount(1);
      await expect(audit.filter({ hasText: 'UPDATE' }).filter({ hasText: 'v2' })).toHaveCount(1);
      await agent.assert('The credentials card shows version 1 with its masked username and password.');
    });
  },
);

test('a member of the supplier org cannot open bmc secrets', { timeout: 300_000 }, async ({ app, screen }) => {
  const { user, api } = await createUser();
  await withSupplierMembership(api, user.email, async (supplier) => {
    await setActiveOrganization(api, supplier.id);
    expect((await api.request('GET', `/api/v1/devices/${NETWORKED_SERVER}/secrets/versions`)).status).toBe(403);

    await signIn(app, screen, user.email, secrets.get('test-password'));
    await expectAppShell(screen);
    await openServerTab(app, screen, NETWORKED_SERVER, '');
    await expect(screen.getByRole('tab', 'BMC Secrets')).toHaveCount(0);

    await app.open(`/dcim/servers/${NETWORKED_SERVER}/bmc-secrets`);
    await expect(screen.getByText("You don't have access to this server's BMC secrets.")).toBeVisible({
      timeout: 30_000,
    });
    await expect(screen.getByRole('button', 'Create new version')).toHaveCount(0);
  });
});
