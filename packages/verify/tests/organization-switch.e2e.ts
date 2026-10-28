// Proves: switching organization swaps the sidebar and the data shown, and the choice survives a reload.
// Setup: a fresh user owns a new customer org and joins the seeded supplier org as a member, removed afterwards.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createUser, OWNER_EMAIL, signIn } from '../support/auth.js';
import {
  createOrganization,
  expectActiveOrganization,
  openMembers,
  setActiveOrganization,
  switchOrganization,
  withSupplierMembership,
} from '../support/organizations.js';

test(
  'switching organization changes the sidebar and the data shown, and survives a reload',
  { timeout: 360_000 },
  async ({ app, screen, browser }) => {
    const { user, api } = await createUser();
    const customer = await createOrganization(api, 'customer');
    await withSupplierMembership(api, user.email, async (supplier) => {
      await setActiveOrganization(api, supplier.id);
      await signIn(app, screen, user.email, secrets.get('test-password'));
      await expectActiveOrganization(screen, supplier.name);
      await expect(screen.getByRole('button', 'Zone Management')).toBeVisible();
      await openMembers(screen, user.email);
      await expect(screen.getByText(OWNER_EMAIL)).toBeVisible();

      await switchOrganization(screen, customer.name);
      await expectActiveOrganization(screen, customer.name);
      await expect(screen.getByRole('heading', 'No deployments yet')).toBeVisible();
      await expect(screen.getByRole('button', 'Zone Management')).toHaveCount(0);
      await openMembers(screen, user.email);
      await expect(screen.getByText(OWNER_EMAIL)).toHaveCount(0);

      await browser.reload();
      await expectActiveOrganization(screen, customer.name);
      await expect(screen.getByText(user.email)).toBeVisible();
      await expect(screen.getByText(OWNER_EMAIL)).toHaveCount(0);
    });
  },
);
