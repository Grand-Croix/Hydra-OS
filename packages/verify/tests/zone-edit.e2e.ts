// Proves: renaming a zone in its Edit dialog and editing its primary and shipping addresses persist.
// Setup: the seeded owner on a fresh zone with only a primary address, deleted afterwards.
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { signIn } from '../support/auth.js';
import { expectAppShell } from '../support/organizations.js';
import { DENVER, fillAddress, freshZoneName, readZone, withZone } from '../support/zones.js';

const SHIPPING = { ...DENVER, addressLineOne: '200 Dock Rd', city: 'Aurora' };

test(
  'renaming a zone and editing its primary and shipping addresses persist',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withZone('edit', async (zone, owner) => {
      const renamed = freshZoneName('renamed');
      const login = credentials.user('owner');
      await signIn(app, screen, login.username, login.password);
      await expectAppShell(screen);
      await app.open(`/dcim/zones/${zone.id}`);

      await screen.getByRole('link', { name: 'Edit', exact: true }).tap({ timeout: 30_000 });
      await screen.getByRole('dialog', 'Edit Zone').getByLabel('Zone Name').fill(renamed);
      await screen.getByRole('button', 'Save Changes').tap();
      await expect(screen.getByRole('dialog', 'Edit Zone')).toHaveCount(0, { timeout: 30_000 });
      await expect(screen.getByRole('heading', renamed)).toBeVisible({ timeout: 30_000 });

      await screen.getByRole('link', 'Edit primary address').tap();
      const primary = screen.getByRole('dialog', 'Change Primary Address');
      await fillAddress(screen, primary, DENVER);
      await primary.getByRole('button', 'Update Primary Address').tap();
      await expect(primary).toHaveCount(0, { timeout: 30_000 });
      await expect(screen.getByText(/1700 Lincoln St.*Denver/)).toBeVisible({ timeout: 30_000 });

      await screen.getByRole('link', 'Edit shipping address').tap();
      const shipping = screen.getByRole('dialog', 'Change Shipping Address');
      await fillAddress(screen, shipping, SHIPPING);
      await shipping.getByRole('button', 'Update Shipping Address').tap();
      await expect(shipping).toHaveCount(0, { timeout: 30_000 });
      await expect(screen.getByText(/200 Dock Rd.*Aurora/)).toBeVisible({ timeout: 30_000 });

      await browser.reload();
      await expect(screen.getByRole('heading', renamed)).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByText(/1700 Lincoln St.*Denver/)).toBeVisible();
      await expect(screen.getByText(/200 Dock Rd.*Aurora/)).toBeVisible();
      await agent.assert(
        'The zone overview shows the new name, a Denver primary address and an Aurora shipping address.',
      );

      const saved = await readZone(owner, zone.id);
      expect(saved.name).toBe(renamed);
      expect(saved.primaryAddress).toMatchObject({ city: 'Denver', latitude: DENVER.latitude });
      expect(saved.shippingAddress).toMatchObject({ city: 'Aurora', addressLineOne: '200 Dock Rd' });
    });
  },
);
