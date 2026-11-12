// Proves: a VRF can be created, browsed on its Prefixes, VLANs, IP addresses and IP ranges tabs, edited, and deleted once empty.
// Setup: a fresh supplier org; one prefix, VLAN, address and range are put in the new VRF over the API.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import {
  create,
  expectRow,
  expectToast,
  idOf,
  openTab,
  rejection,
  remove,
  signInToLab,
  withIpamLab,
} from '../support/ipam.js';

test(
  'a vrf can be created, browsed by tab, edited and deleted',
  { timeout: 300_000 },
  async ({ app, screen, browser }) => {
    await withIpamLab(async (lab) => {
      const name = lab.name('vrf');
      await signInToLab(app, screen, lab.owner.user.email);
      await app.open('/ipam/vrfs/create');
      await screen.getByLabel('Name').fill(name);
      await screen.getByLabel('Route distinguisher').fill('65010:1');
      await screen.getByRole('button', { name: 'Create VRF' }).tap();
      await expect(screen.getByText('VRF created')).toBeVisible({ timeout: 30_000 });
      await expectRow(screen, name);

      const vrfId = await idOf(lab.api, '/ipam/vrfs', 'name', name);
      const prefixId = await create(lab.api, '/ipam/prefixes', { prefix: '10.20.0.0/24', vrfId });
      const vlanId = await create(lab.api, '/ipam/vlans', { name: lab.name('vlan'), vid: 120, vrfId });
      const ipId = await create(lab.api, '/ipam/ip-addresses', { address: '10.20.0.5/24', vrfId });
      const rangeId = await create(lab.api, '/ipam/ip-ranges', { prefixId, start: '10.20.0.100', end: '10.20.0.120' });

      await app.open(`/ipam/vrfs/${vrfId}`);
      await openTab(screen, 'Prefixes');
      await expectRow(screen, '10.20.0.0/24');
      await openTab(screen, 'VLANs');
      await expectRow(screen, lab.name('vlan'));
      await openTab(screen, 'IP addresses');
      await expectRow(screen, '10.20.0.5');
      await openTab(screen, 'IP ranges');
      await expectRow(screen, '10.20.0.100');

      await screen.getByRole('main').getByRole('link', { name: 'Edit', exact: true }).tap();
      await screen.getByLabel('Description').fill('edited by verify');
      await screen.getByRole('button', { name: 'Save Changes' }).tap();
      await expect(screen.getByText('VRF updated')).toBeVisible({ timeout: 30_000 });
      await expect(browser).toHaveURL(new RegExp(`/ipam/vrfs/${vrfId}$`), { timeout: 30_000 });
      await expect(screen.getByText('edited by verify').first()).toBeVisible();

      await screen.getByRole('main').getByRole('link', { name: 'Delete', exact: true }).tap();
      await screen.getByRole('alertdialog').getByRole('button', { name: 'Delete VRF' }).tap();
      await expectToast(screen, 'Cannot delete VRF: it still holds 1 prefix, 1 VLAN, 1 IP address and 1 IP range.');
      await expect(screen.getByRole('listitem').filter({ hasText: 'VRF deleted' })).toHaveCount(0);
      await expect(browser).toHaveURL(new RegExp(`/ipam/vrfs/${vrfId}`));
      expect((await rejection(lab.api, 'GET', `/ipam/vrfs/${vrfId}`)).status).toBe(200);

      for (const path of [`/ipam/ip-ranges/${rangeId}`, `/ipam/ip-addresses/${ipId}`, `/ipam/vlans/${vlanId}`]) {
        await remove(lab.api, path);
      }
      await remove(lab.api, `/ipam/prefixes/${prefixId}`);
      await app.open(`/ipam/vrfs/${vrfId}/delete`);
      await screen.getByRole('alertdialog').getByRole('button', { name: 'Delete VRF' }).tap();
      await expect(screen.getByText('VRF deleted')).toBeVisible({ timeout: 30_000 });
      expect((await rejection(lab.api, 'GET', `/ipam/vrfs/${vrfId}`)).status).toBe(404);
    });
  },
);
