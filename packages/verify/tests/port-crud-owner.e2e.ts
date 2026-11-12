// Proves: an Owner can create a power port from its form, rename it on its edit page and delete it.
// Setup: a fresh supplier lab with a SQL-seeded switch to hold the port.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { chooseDevice, freshName, listedPortIds, withCablingLab } from '../support/cabling.js';
import { signInToApp } from '../support/team.js';

test(
  'an owner creates, renames and deletes a power port in the app',
  { timeout: 300_000 },
  async ({ app, agent, browser, screen }) => {
    await withCablingLab(async (lab) => {
      const { api } = lab.owner;
      const { switchA } = lab.devices;
      const name = freshName('psu');
      const renamed = freshName('psu-renamed');
      await signInToApp(app, screen, lab.owner.user.email, secrets.get('test-password'));

      await app.open('/dcim/power-ports');
      await screen.getByRole('link', 'Create Power Port').tap();
      await screen.getByLabel('Name').fill(name);
      await chooseDevice(screen, switchA);
      await screen.getByRole('button', 'Create Power Port').tap();
      await expect(browser).toHaveURL(/\/dcim\/power-ports$/, { timeout: 30_000 });
      await expect(screen.getByRole('link', name)).toBeVisible({ timeout: 30_000 });
      const [created] = await listedPortIds(api, 'powerPort', switchA);
      expect(created).toBeDefined();

      await app.open(`/dcim/power-ports/${created}`);
      await screen.getByRole('link', 'Edit').tap();
      await expect(screen.getByLabel('Name')).toHaveValue(name, { timeout: 30_000 });
      await screen.getByLabel('Name').fill(renamed);
      await screen.getByRole('button', 'Save Changes').tap();
      await expect(screen.getByRole('heading', renamed)).toBeVisible({ timeout: 30_000 });

      await screen.getByRole('link', 'Delete').tap();
      await screen.getByRole('button', 'Delete Power Port').tap();
      await expect(browser).toHaveURL(/\/dcim\/power-ports$/, { timeout: 30_000 });
      expect(await listedPortIds(api, 'powerPort', switchA)).toEqual([]);
      await agent.assert('The power ports list no longer shows the deleted power port.');
    });
  },
);
