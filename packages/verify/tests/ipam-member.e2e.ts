// Proves: a Member can create IPAM records but is offered no edit or delete, and the API refuses both.
// Setup: a fresh supplier org with a Member teammate; the owner seeds a prefix and gateway address over the API.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { create, freshAsn, idOf, rejection, signInToLab, withIpamLab } from '../support/ipam.js';

test(
  'a member creates ipam records but cannot edit or delete them',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withIpamLab(async (lab) => {
      const member = await lab.teammate('member');
      const name = lab.name('vrf');
      await signInToLab(app, screen, member.user.email);

      await app.open('/ipam/vrfs/create');
      await screen.getByLabel('Name').fill(name);
      await screen.getByRole('button', { name: 'Create VRF' }).tap();
      await expect(screen.getByText('VRF created')).toBeVisible({ timeout: 30_000 });
      const vrfId = await idOf(member.api, '/ipam/vrfs', 'name', name);

      await app.open(`/ipam/vrfs/${vrfId}`);
      await expect(screen.getByRole('heading', { name })).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('main').getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
      await expect(screen.getByRole('main').getByRole('link', { name: 'Delete', exact: true })).toHaveCount(0);
      await agent.assert('The VRF page shows its details and offers the member no edit or delete action.');

      const prefixId = await create(member.api, '/ipam/prefixes', { prefix: '10.87.0.0/24', vrfId });
      const records = {
        vrf: `/ipam/vrfs/${vrfId}`,
        prefix: `/ipam/prefixes/${prefixId}`,
        vlan: `/ipam/vlans/${await create(member.api, '/ipam/vlans', { name: lab.name('vlan'), vid: 300 })}`,
        ip: `/ipam/ip-addresses/${await create(member.api, '/ipam/ip-addresses', { address: '10.87.0.1/24', vrfId })}`,
        asn: `/asns/${await create(member.api, '/asns', { asn: freshAsn() })}`,
      };
      for (const path of Object.values(records)) {
        expect({
          path,
          status: (await rejection(member.api, 'PATCH', path, { description: 'member edit' })).status,
        }).toEqual({
          path,
          status: 403,
        });
        expect({ path, status: (await rejection(member.api, 'DELETE', path, {})).status }).toEqual({
          path,
          status: 403,
        });
      }
    });
  },
);
