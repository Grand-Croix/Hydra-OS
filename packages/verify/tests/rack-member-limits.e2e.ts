// Proves: a Member creates a rack but sees no Edit or Delete on it, and the API refuses both with 403.
// Setup: a fresh user joins the seeded supplier org as a Member, removed afterwards; racks are made in sim-zone.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createUser, signIn } from '../support/auth.js';
import { expectAppShell, setActiveOrganization, withSupplierMembership } from '../support/organizations.js';
import { pickOption, racksNamed, SIM_ZONE, statusOf, toast, withRackLab } from '../support/racks.js';

test('a member creates a rack but cannot edit or delete one', { timeout: 300_000 }, async ({ app, agent, screen }) => {
  await withRackLab(async (lab) => {
    const { user, api } = await createUser();
    await withSupplierMembership(api, user.email, async (supplier) => {
      await setActiveOrganization(api, supplier.id);
      const name = lab.name('member');
      await signIn(app, screen, user.email, secrets.get('test-password'));
      await expectAppShell(screen);

      await app.open('/dcim/racks');
      await screen.getByRole('link', { name: 'Create Rack' }).tap();
      await pickOption(screen, 'Zone', 'Search zones…', SIM_ZONE);
      await screen.getByLabel('Name').fill(name);
      await screen.getByRole('button', { name: 'Create Rack' }).tap();
      await expect(toast(screen, 'Rack created')).toBeVisible({ timeout: 30_000 });
      const [rack] = await racksNamed(lab.owner, name);
      if (!rack) throw new Error(`the member's rack ${name} was not created`);

      await screen.getByLabel('Search racks').fill(name);
      await screen.getByRole('row').filter({ hasText: name }).tap();
      const panel = screen.getByRole('dialog', { name });
      await expect(panel).toBeVisible({ timeout: 30_000 });
      await expect(panel.getByRole('link', { name: 'Edit' })).toHaveCount(0);

      await app.open(`/dcim/racks/${rack.id}`);
      await expect(screen.getByRole('heading', { name })).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('link', { name: 'Edit' })).toHaveCount(0);
      await expect(screen.getByRole('link', { name: 'Delete' })).toHaveCount(0);
      await agent.assert(`The ${name} rack page offers no way to edit or delete the rack.`);

      const path = `/api/v1/dcim/racks/${rack.id}`;
      expect(await statusOf(api, 'PATCH', path, { name: lab.name('hijacked') })).toBe(403);
      expect(await statusOf(api, 'DELETE', path, {})).toBe(403);
      expect((await racksNamed(lab.owner, name)).map((listed) => listed.name)).toEqual([name]);
    });
  });
});
