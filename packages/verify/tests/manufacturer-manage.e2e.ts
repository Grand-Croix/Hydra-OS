// Proves: an Admin creates, views, edits and deletes a manufacturer, and a duplicate name in any case is refused.
// Setup: a fresh user who joins the seeded supplier org as Admin; every manufacturer is freshly named and removed afterwards.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { manufacturersNamed, withHardware, withSupplierTeammate } from '../support/hardware.js';
import { signInToApp } from '../support/team.js';

test(
  'an admin manages a manufacturer and a duplicate name in any case is refused',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withHardware(async (fixtures) => {
      await withSupplierTeammate('admin', async (admin) => {
        const name = fixtures.name('maker');
        const renamed = fixtures.name('maker renamed');
        await signInToApp(app, screen, admin.user.email, secrets.get('test-password'));

        await app.open('/manufacturers/create');
        await screen.getByLabel('Name').fill(name);
        await screen.getByLabel('Description').fill('Made by the hardware catalog verification');
        await screen.getByRole('button', 'Create Manufacturer').tap();
        await expect(screen.getByText('Manufacturer created')).toBeVisible({ timeout: 30_000 });
        const [created] = await manufacturersNamed(admin.api, name);
        if (!created) throw new Error('the manufacturer was not created');

        await app.open('/manufacturers/create');
        await screen.getByLabel('Name').fill(name.toUpperCase());
        await screen.getByRole('button', 'Create Manufacturer').tap();
        await expect(screen.getByText('A manufacturer with this name already exists')).toBeVisible({ timeout: 30_000 });
        expect(await manufacturersNamed(admin.api, name)).toEqual([created]);

        await app.open(`/manufacturers/${created.id}`);
        await expect(screen.getByText('Made by the hardware catalog verification').first()).toBeVisible({
          timeout: 30_000,
        });
        await screen.getByRole('tab', 'Device models').tap();
        await expect(screen.getByText('No device models')).toBeVisible({ timeout: 30_000 });
        await screen.getByRole('tab', 'Metadata').tap();
        await agent.assert(`The ${name} manufacturer page shows Overview, Device models and Metadata tabs.`);

        await app.open(`/manufacturers/${created.id}/edit`);
        await expect(screen.getByLabel('Name')).toHaveValue(name, { timeout: 30_000 });
        await screen.getByLabel('Name').fill(renamed);
        await screen.getByRole('button', 'Save Changes').tap();
        await expect(screen.getByText('Manufacturer updated')).toBeVisible({ timeout: 30_000 });
        expect((await manufacturersNamed(admin.api, renamed)).map((found) => found.id)).toEqual([created.id]);

        await app.open(`/manufacturers/${created.id}/delete`);
        await screen.getByRole('button', 'Delete Manufacturer').tap();
        await expect(screen.getByText('Manufacturer deleted')).toBeVisible({ timeout: 30_000 });
        expect(await manufacturersNamed(admin.api, renamed)).toEqual([]);
      });
    });
  },
);
