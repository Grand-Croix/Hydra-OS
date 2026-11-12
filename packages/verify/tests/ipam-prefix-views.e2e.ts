// Proves: a prefix created inside a VRF lists with its utilization in the table and tree views and on the VRF's Prefixes tab.
// Setup: a fresh supplier org with a VRF; three addresses in the new /29 are created over the API.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { choose, create, expectRow, idOf, openTab, signInToLab, withIpamLab } from '../support/ipam.js';

test(
  'a prefix shows its utilization in the table and tree views and on its vrf',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withIpamLab(async (lab) => {
      const vrfName = lab.name('vrf');
      const vrfId = await create(lab.api, '/ipam/vrfs', { name: vrfName });
      await signInToLab(app, screen, lab.owner.user.email);

      await app.open('/ipam/prefixes/create');
      await screen.getByLabel('Prefix').fill('10.30.0.0/29');
      await choose(screen, 'VRF', vrfName);
      await screen.getByRole('button', { name: 'Create Prefix' }).tap();
      await expect(screen.getByText('Prefix created')).toBeVisible({ timeout: 30_000 });
      const prefixId = await idOf(lab.api, '/ipam/prefixes', 'prefix', '10.30.0.0/29');
      for (const host of [1, 2, 3])
        await create(lab.api, '/ipam/ip-addresses', { address: `10.30.0.${host}/29`, vrfId });

      await app.open('/ipam/prefixes');
      const row = screen.getByRole('main').getByRole('row').filter({ hasText: '10.30.0.0/29' });
      await expect(row.getByRole('meter', { name: 'Utilization' })).toHaveAttribute('aria-valuenow', '50', {
        timeout: 30_000,
      });
      await screen.getByRole('button', { name: 'Tree view' }).tap();
      await expect(screen.getByText('Filter by VRF or zone to see its prefix hierarchy.')).toBeVisible({
        timeout: 30_000,
      });
      await app.open(`/ipam/prefixes?view=tree&filters=${encodeURIComponent(`vrf:eq:${vrfName}`)}`);
      const node = screen.getByRole('main').getByRole('row').filter({ hasText: '10.30.0.0/29' });
      await expect(node.getByRole('meter', { name: 'Utilization' })).toHaveAttribute('aria-valuenow', '50', {
        timeout: 30_000,
      });
      await agent.assert('The prefix tree lists 10.30.0.0/29 at 50% utilization with 3 IP addresses.');

      await app.open(`/ipam/vrfs/${vrfId}`);
      await openTab(screen, 'Prefixes');
      await expectRow(screen, '10.30.0.0/29');
      await app.open(`/ipam/prefixes/${prefixId}`);
      await expect(screen.getByRole('main').getByText(vrfName).first()).toBeVisible({ timeout: 30_000 });
    });
  },
);
