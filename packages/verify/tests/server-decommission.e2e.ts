// Proves: decommissioning from Settings asks for confirmation and moves the server to Decommissioned, and it's refused while the server is rented.
// Setup: SQL-seeded supplier servers, one idle and one with an active rental.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { ownerApi } from '../support/organizations.js';
import {
  decommissionStatus,
  listServers,
  openServerTab,
  readServer,
  signInAsOwner,
  withServer,
} from '../support/servers.js';

test('decommission confirms and moves the server to decommissioned', { timeout: 300_000 }, async ({ app, screen }) => {
  await withServer({ label: 'decommission' }, async (server) => {
    await signInAsOwner(app, screen);
    await openServerTab(app, screen, server.id, 'settings');
    await screen.getByRole('button', 'Decommission Server').tap();
    const confirm = screen.getByRole('alertdialog');
    await expect(confirm).toContainText('this action is not reversible');
    await confirm.getByRole('button', 'Cancel').tap();
    const owner = await ownerApi();
    expect((await readServer(owner, server.id)).deletedAt).toBeNull();

    await screen.getByRole('button', 'Decommission Server').tap();
    await screen.getByRole('alertdialog').getByRole('button', 'Decommission Server').tap();
    await expect(screen.getByText('Server has been decommissioned successfully')).toBeVisible({ timeout: 30_000 });
    expect((await readServer(owner, server.id)).deletedAt).not.toBeNull();
    expect(await listServers(owner, `search=${server.name}`)).not.toContain(server.id);

    await app.open('/dcim/servers/decommissioned');
    await screen.getByLabel('Search decommissioned servers').fill(server.name);
    await expect(screen.getByRole('row').filter({ hasText: server.name })).toBeVisible({ timeout: 30_000 });
  });
});

test('a rented server cannot be decommissioned', { timeout: 240_000 }, async ({ app, screen }) => {
  await withServer({ label: 'rented', rented: true }, async (server) => {
    await signInAsOwner(app, screen);
    await openServerTab(app, screen, server.id, 'settings');
    await expect(screen.getByText('Cannot decommission server with active rental')).toBeVisible({ timeout: 30_000 });
    await expect(screen.getByRole('button', 'Decommission Server')).toBeDisabled();
    const owner = await ownerApi();
    expect(await decommissionStatus(owner, server.id)).toBe(400);
    expect((await readServer(owner, server.id)).deletedAt).toBeNull();
  });
});
