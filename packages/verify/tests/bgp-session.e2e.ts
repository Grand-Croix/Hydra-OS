// Proves: a session built from picked records saves exactly those records, edits and deletes, and a taken name is refused.
// Setup: seeded owner in the supplier org with seeded ASNs 65000/64512, device cpu-3 and an IPAM address; names are unique per run.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { pick, signInAsSupplier, withBgpLab } from '../support/bgp.js';

const TAKEN = 'BGP session name must be unique per organization';

test(
  'a BGP session saves the picked records, edits and deletes, and refuses a taken name',
  { timeout: 420_000 },
  async ({ app, screen, browser }) => {
    await withBgpLab(async (lab) => {
      const name = lab.name('session');
      const renamed = lab.name('renamed');
      const device = await lab.device('cpu-3');
      const local = await lab.seededAsn(65000);
      const remote = await lab.seededAsn(64512);
      const [address] = await lab.addresses();
      if (!address) throw new Error('the supplier has no IP address to pick');

      await signInAsSupplier(app, screen);
      await app.open('/bgp/sessions/create');
      await screen.getByLabel('Name').fill(name);
      await pick(screen, screen.getByRole('combobox', 'Device'), device.name, `${device.name} · Server`);
      await pick(screen, screen.getByRole('combobox', 'Local ASN'), 'AS65000', /^AS65000\b/);
      await pick(screen, screen.getByRole('combobox', 'Remote ASN'), 'AS64512', /^AS64512\b/);
      await pick(screen, screen.getByRole('combobox', 'Remote address'), address.address, address.option);
      await screen.getByRole('button', 'Create BGP Session').tap();
      await expect(browser).toHaveURL(/\/bgp\/sessions\/[0-9a-f-]{36}/, { timeout: 30_000 });

      const [created] = await lab.sessionsNamed(name);
      if (!created) throw new Error(`the session ${name} was not created`);
      expect(created).toMatchObject({
        status: 'ACTIVE',
        deviceId: device.id,
        localAsnId: local.id,
        remoteAsnId: remote.id,
        localAddressId: null,
        remoteAddressId: address.id,
      });
      for (const shown of [device.name, 'AS65000', 'AS64512', address.address]) {
        await expect(screen.getByRole('main')).toContainText(shown, { timeout: 30_000 });
      }

      await screen.getByRole('link', 'Edit').tap();
      await screen.getByLabel('Name').fill(renamed);
      await screen.getByRole('combobox', 'Status').tap();
      await screen.getByRole('option', 'Planned').tap();
      await screen.getByRole('button', 'Save Changes').tap();
      await expect(screen.getByText('BGP session updated')).toBeVisible({ timeout: 30_000 });
      expect(await lab.session(created.id)).toMatchObject({
        name: renamed,
        status: 'PLANNED',
        deviceId: device.id,
        remoteAddressId: address.id,
      });

      await app.open('/bgp/sessions/create');
      await screen.getByLabel('Name').fill(renamed);
      await screen.getByRole('button', 'Create BGP Session').tap();
      await expect(screen.getByText(TAKEN)).toBeVisible({ timeout: 30_000 });
      expect(await lab.sessionsNamed(renamed)).toHaveLength(1);
      const other = await lab.createSession('other');
      expect(await lab.refusal('PATCH', `/api/v1/bgp/sessions/${other.id}`, { name: renamed })).toEqual({
        status: 409,
        message: TAKEN,
      });

      await app.open(`/bgp/sessions/${created.id}`);
      await screen.getByRole('link', 'Delete').tap();
      await screen.getByRole('button', 'Delete BGP Session').tap();
      await expect(browser).toHaveURL(/\/bgp\/sessions\/?$/, { timeout: 30_000 });
      expect(await lab.session(created.id)).toBeNull();
    });
  },
);
