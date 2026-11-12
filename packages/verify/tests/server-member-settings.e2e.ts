// Proves: a Member of the supplier org gets no Edit action in a server's side panel, is told on Settings they can't edit it, and the API refuses the update.
// Setup: a SQL-seeded supplier server; a fresh user who joins the supplier org as a Member, removed afterwards.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createUser, signIn } from '../support/auth.js';
import { expectAppShell, setActiveOrganization, withSupplierMembership } from '../support/organizations.js';
import { expectServerRow, withServer } from '../support/servers.js';

test('a member of the supplier org cannot edit a server', { timeout: 300_000 }, async ({ app, screen }) => {
  await withServer({ label: 'member-settings' }, async (server) => {
    const { user, api } = await createUser();
    await withSupplierMembership(api, user.email, async (supplier) => {
      await setActiveOrganization(api, supplier.id);
      expect((await api.request('PATCH', `/api/v1/servers/${server.id}`, { nickname: 'blocked' })).status).toBe(403);

      await signIn(app, screen, user.email, secrets.get('test-password'));
      await expectAppShell(screen);
      await app.open('/dcim/servers');
      await expectServerRow(screen, server);
      await screen.getByRole('row').filter({ hasText: server.name }).getByText(server.ipv4).tap();
      const panel = screen.getByRole('dialog');
      await expect(panel.getByRole('link', 'Open full page')).toBeVisible({ timeout: 30_000 });
      await expect(panel.getByRole('link', 'Edit')).toHaveCount(0);
      await expect(panel.getByRole('button', 'Edit')).toHaveCount(0);

      await app.open(`/dcim/servers/${server.id}/settings`);
      await expect(screen.getByText("You don't have permission to edit this server's settings.")).toBeVisible({
        timeout: 30_000,
      });
      await expect(screen.getByRole('button', 'Save')).toHaveCount(0);
      await expect(screen.getByRole('button', 'Decommission Server')).toHaveCount(0);
    });
  });
});
