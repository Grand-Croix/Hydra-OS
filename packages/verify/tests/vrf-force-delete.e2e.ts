// Proves: a refused VRF delete offers to cascade with counts, and deleting through it removes the VRF and everything it holds, each with a changelog entry and one atomic event; a Member's forced delete is refused.
// Setup: a fresh supplier org with a Member; the owner fills a VRF with a prefix, VLAN, address, range and gateway over the API.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { forced, ipamChangelogActions, succeededDeletes } from '../support/force-delete.js';
import { create, expectToast, rejection, signInToLab, withIpamLab } from '../support/ipam.js';

test(
  'a vrf is deleted with everything it holds through the cascade its refused delete offers',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withIpamLab(async (lab) => {
      const vrfId = await create(lab.api, '/ipam/vrfs', { name: lab.name('vrf') });
      const prefixId = await create(lab.api, '/ipam/prefixes', { prefix: '10.95.0.0/24', vrfId });
      const ipId = await create(lab.api, '/ipam/ip-addresses', { address: '10.95.0.1/24', vrfId });
      const vlanId = await create(lab.api, '/ipam/vlans', { name: lab.name('vlan'), vid: 195, vrfId });
      const rangeId = await create(lab.api, '/ipam/ip-ranges', { prefixId, start: '10.95.0.100', end: '10.95.0.120' });
      const gatewayId = await create(lab.api, '/ipam/gateways', { prefixId, gatewayIpId: ipId, vrfId });
      const held = [
        { table: 'Vrf', id: vrfId, path: `/ipam/vrfs/${vrfId}` },
        { table: 'Prefix', id: prefixId, path: `/ipam/prefixes/${prefixId}` },
        { table: 'IpAddress', id: ipId, path: `/ipam/ip-addresses/${ipId}` },
        { table: 'Vlan', id: vlanId, path: `/ipam/vlans/${vlanId}` },
        { table: 'IpRange', id: rangeId, path: `/ipam/ip-ranges/${rangeId}` },
        { table: 'Gateway', id: gatewayId, path: `/ipam/gateways/${gatewayId}` },
      ];
      const member = await lab.teammate('member');
      expect((await rejection(member.api, 'DELETE', forced(`/ipam/vrfs/${vrfId}`))).status).toBe(403);
      expect((await rejection(lab.api, 'GET', `/ipam/vrfs/${vrfId}`)).status).toBe(200);

      await signInToLab(app, screen, lab.owner.user.email);
      await app.open(`/ipam/vrfs/${vrfId}/delete`);
      const dialog = screen.getByRole('alertdialog');
      await dialog.getByRole('button', { name: 'Delete VRF' }).tap();
      await expectToast(
        screen,
        'Cannot delete VRF: it still holds 1 prefix, 1 VLAN, 1 IP address, 1 IP range and 1 gateway.',
      );
      await expect(dialog.getByRole('listitem')).toHaveText(
        ['1 prefix', '1 VLAN', '1 IP address', '1 IP range', '1 gateway'],
        { timeout: 30_000 },
      );
      await agent.assert(
        'The delete dialog says the VRF still holds records and offers to delete it with all of them.',
      );

      await dialog.getByRole('button', { name: 'Delete everything' }).tap();
      await expectToast(screen, 'VRF deleted');
      await expect(browser).toHaveURL(/\/ipam\/vrfs\/?$/, { timeout: 30_000 });

      for (const { table, id, path } of held) {
        expect({
          table,
          status: (await rejection(lab.api, 'GET', path)).status,
          changelog: await ipamChangelogActions(lab.api, table, id),
        }).toEqual({ table, status: 404, changelog: expect.arrayContaining(['delete']) });
        expect(await succeededDeletes(lab.api, id)).toEqual([
          expect.objectContaining({ actionKey: 'ipam.delete', durability: 'ATOMIC', outcome: 'SUCCEEDED' }),
        ]);
      }
    });
  },
);
