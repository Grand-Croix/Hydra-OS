// Proves: the Servers list shows a server's name, IP, CPU, listing, price, health and status, a row opens a side panel with its zone, and decommissioned servers have their own tab.
// Setup: two SQL-seeded supplier servers, one healthy in inventory and one already decommissioned.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { ownerApi } from '../support/organizations.js';
import { CPU_MODEL, expectServerRow, listServers, signInAsOwner, withServer } from '../support/servers.js';

test(
  'the servers list shows each column, opens a side panel with the zone, and keeps decommissioned servers apart',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withServer({ label: 'listed', lifecycle: 'INVENTORY', healthy: true }, async (active) => {
      await withServer({ label: 'retired', decommissioned: true }, async (retired) => {
        const owner = await ownerApi();
        expect(await listServers(owner, `search=${retired.name}`)).not.toContain(retired.id);
        expect(await listServers(owner, `decommissioned=true&search=${retired.name}`)).toContain(retired.id);

        await signInAsOwner(app, screen);
        await app.open('/dcim/servers');
        await expectServerRow(screen, active);
        const row = screen.getByRole('row').filter({ hasText: active.name });
        await expect(row).toContainText(active.ipv4);
        await expect(row).toContainText(CPU_MODEL);
        await expect(row).toContainText(/unlisted/i);
        await expect(row).toContainText('$2.50 /Hr');
        await expect(row).toContainText('$1.25 /Hr - Floor');
        await expect(row).toContainText(/inventory/i);
        await expect(row.getByRole('img', 'Healthy')).toBeVisible();

        await row.getByText(active.ipv4).tap();
        const panel = screen.getByRole('dialog');
        await expect(panel.getByRole('heading', active.name)).toBeVisible({ timeout: 30_000 });
        await expect(panel.getByText('Location', { exact: true })).toBeVisible();
        await expect(panel.getByText('sim-zone').first()).toBeVisible();
        await expect(panel.getByText(CPU_MODEL)).toBeVisible();
        await expect(panel.getByRole('link', 'Open full page')).toBeVisible();
        await expect(panel.getByRole('link', 'Edit')).toBeVisible();
        await agent.assert(
          `The side panel for ${active.name} shows its location in sim-zone, its hardware and that it is unlisted.`,
        );

        await screen.getByRole('button', 'Close').first().tap();
        await screen.getByRole('tab', 'Decommissioned Servers').tap();
        await screen.getByLabel('Search decommissioned servers').fill(retired.name);
        await expect(screen.getByRole('row').filter({ hasText: retired.name })).toBeVisible({ timeout: 30_000 });
        await expect(screen.getByRole('row').filter({ hasText: active.name })).toHaveCount(0);
      });
    });
  },
);
