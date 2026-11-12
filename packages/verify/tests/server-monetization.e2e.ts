// Proves: a server's price and listing set in Settings persist, and the list's bulk Update Monetization applies them to several servers.
// Setup: SQL-seeded offline supplier servers, so a listing never reaches the on-demand marketplace.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { ownerApi } from '../support/organizations.js';
import { openServerTab, readServer, signInAsOwner, withServer } from '../support/servers.js';

test(
  'monetization set in settings persists, listed and unlisted',
  { timeout: 300_000 },
  async ({ app, screen, browser }) => {
    await withServer({ label: 'priced' }, async (server) => {
      const owner = await ownerApi();
      await signInAsOwner(app, screen);
      await openServerTab(app, screen, server.id, 'settings');
      await screen.getByLabel('Server/Week').first().fill('504.00');
      await screen.getByLabel('Server/Week').last().fill('252.00');
      await screen.getByRole('switch', /^List in .* Inventory$/).check();
      await screen.getByRole('button', 'Update Monetization').tap();
      await expect(screen.getByText('Server monetization updated successfully')).toBeVisible({ timeout: 30_000 });

      const listed = await readServer(owner, server.id);
      expect(listed.listing.isActive).toBe(true);
      expect(listed.listing.onDemandPrice.perHour.total).toBe(300);
      expect(listed.listing.interruptiblePrice.perHour.total).toBe(150);

      await browser.reload();
      await expect(screen.getByLabel('Server/Week').first()).toHaveValue('$504.00', { timeout: 30_000 });
      await screen.getByRole('switch', /^List in .* Inventory$/).uncheck();
      await screen.getByRole('button', 'Update Monetization').tap();
      await expect(screen.getByText('Server monetization updated successfully')).toBeVisible({ timeout: 30_000 });
      expect((await readServer(owner, server.id)).listing.isActive).toBe(false);
    });
  },
);

test('bulk update monetization prices several servers at once', { timeout: 300_000 }, async ({ app, screen }) => {
  const tag = `bulk${Date.now().toString(36)}`;
  await withServer({ label: tag }, async (first) => {
    await withServer({ label: tag }, async (second) => {
      await signInAsOwner(app, screen);
      await app.open('/dcim/servers');
      await screen.getByLabel('Search servers').fill(tag);
      await expect(screen.getByText('2 results')).toBeVisible({ timeout: 30_000 });
      for (const server of [first, second]) {
        await screen.getByRole('row').filter({ hasText: server.name }).getByRole('checkbox').check();
      }
      await screen.getByRole('button', 'Update Monetization').tap();
      const dialog = screen.getByRole('dialog');
      await expect(dialog).toContainText('2 selected devices', { timeout: 30_000 });
      await dialog.getByLabel('Server/Week').first().fill('672.00');
      await dialog.getByLabel('Server/Week').last().fill('336.00');
      await dialog.getByRole('button', 'Update Monetization').tap();
      await expect(screen.getByText('Updated monetization for 2 servers')).toBeVisible({ timeout: 30_000 });

      const owner = await ownerApi();
      for (const server of [first, second]) {
        const priced = await readServer(owner, server.id);
        expect(priced.listing.onDemandPrice.perHour.total).toBe(400);
        expect(priced.listing.interruptiblePrice.perHour.total).toBe(200);
      }
    });
  });
});
