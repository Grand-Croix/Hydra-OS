// Proves: Networking lists a server's interfaces with their IPs and its rendered netplan per phase, and setting the primary IPv4 persists.
// Setup: read-only against the seeded cpu-2 for netplan; a SQL-seeded server with two addresses for the primary IP change.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { ownerApi } from '../support/organizations.js';
import { NETWORKED_SERVER, openServerTab, primaryIpv4, signInAsOwner, withServer } from '../support/servers.js';

test(
  "networking shows a server's interfaces and its netplan for each phase",
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await signInAsOwner(app, screen);
    await openServerTab(app, screen, NETWORKED_SERVER, 'networking');
    await expect(screen.getByRole('row').filter({ hasText: 'enp0s2' })).toContainText('192.168.200.11/24', {
      timeout: 30_000,
    });
    await agent.assert(
      'The interfaces list shows enp0s2 and an IPMI interface with their addresses, and a netplan YAML is shown.',
    );
    const phase = screen.getByRole('combobox', 'Netplan phase');
    await expect(phase).toContainText('Live / rescue');
    await phase.tap();
    await screen.getByRole('option', 'Deploy / target OS').tap();
    await expect(browser).toHaveURL(/phase=deploy/);
    await expect(phase).toContainText('Deploy / target OS');
    await agent.assert('The netplan card shows a rendered YAML network configuration for the deploy phase.');
  },
);

test('setting the primary ipv4 on networking persists', { timeout: 300_000 }, async ({ app, screen, browser }) => {
  await withServer({ label: 'primary-ip' }, async (server) => {
    const owner = await ownerApi();
    expect(await primaryIpv4(owner, server.id)).toBe(server.ipv4);

    await signInAsOwner(app, screen);
    await openServerTab(app, screen, server.id, 'networking');
    await screen.getByRole('button', 'Primary IPs').tap();
    await screen.getByRole('combobox', 'Primary IPv4').tap();
    await screen.getByRole('option').filter({ hasText: server.secondIpv4 }).tap();
    await screen.getByRole('dialog').getByRole('button', 'Save').tap();
    await expect(screen.getByText('Primary IPs updated')).toBeVisible({ timeout: 30_000 });

    expect(await primaryIpv4(owner, server.id)).toBe(server.secondIpv4);
    await browser.reload();
    await screen.getByRole('button', 'Primary IPs').tap();
    await expect(screen.getByRole('combobox', 'Primary IPv4')).toContainText(server.secondIpv4);
  });
});
