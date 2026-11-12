// Proves: a VRF left holding only a gateway is still refused a plain delete, and a forced delete removes the gateway with a changelog entry and one atomic event.
// Setup: a fresh supplier org; a VRF gets a prefix, an address and a gateway over the API, then the prefix and address are archived on their own.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { forced, ipamChangelogActions, succeededDeletes } from '../support/force-delete.js';
import { create, read, rejection, remove, withIpamLab } from '../support/ipam.js';

test(
  'a vrf holding only a gateway is refused a plain delete and cascades to it when forced',
  { timeout: 180_000 },
  async () => {
    await withIpamLab(async (lab) => {
      const vrfId = await create(lab.api, '/ipam/vrfs', { name: lab.name('vrf') });
      const prefixId = await create(lab.api, '/ipam/prefixes', { prefix: '10.97.0.0/24', vrfId });
      const ipId = await create(lab.api, '/ipam/ip-addresses', { address: '10.97.0.1/24', vrfId });
      const gatewayId = await create(lab.api, '/ipam/gateways', { prefixId, gatewayIpId: ipId, vrfId });
      await remove(lab.api, `/ipam/ip-addresses/${ipId}`);
      await remove(lab.api, `/ipam/prefixes/${prefixId}`);

      expect(await rejection(lab.api, 'DELETE', `/ipam/vrfs/${vrfId}`)).toEqual({
        status: 409,
        message: 'Cannot delete VRF: it still holds 1 gateway. Move or delete them first.',
      });
      expect(await read(lab.api, `/ipam/vrfs/${vrfId}/delete-impact`)).toMatchObject({
        removes: [{ recordType: 'gateway', count: 1, permission: 'ipam:delete' }],
        refusal: null,
      });

      expect((await rejection(lab.api, 'DELETE', forced(`/ipam/vrfs/${vrfId}`))).status).toBe(200);
      expect({
        vrf: (await rejection(lab.api, 'GET', `/ipam/vrfs/${vrfId}`)).status,
        gateway: (await rejection(lab.api, 'GET', `/ipam/gateways/${gatewayId}`)).status,
        changelog: await ipamChangelogActions(lab.api, 'Gateway', gatewayId),
      }).toEqual({ vrf: 404, gateway: 404, changelog: expect.arrayContaining(['delete']) });
      expect(await succeededDeletes(lab.api, gatewayId)).toEqual([
        expect.objectContaining({
          actionKey: 'ipam.delete',
          durability: 'ATOMIC',
          metadata: expect.objectContaining({ cascadeOf: vrfId }),
        }),
      ]);
    });
  },
);
