// Proves: each record a forced port delete removes gets a delete changelog row and exactly one atomic delete event naming the port it went with.
// Setup: a fresh supplier lab with an interface holding an address and cabled to another interface.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { createCable, createPort, portPath, statusOf, withCablingLab } from '../support/cabling.js';
import { changelogOf, forced, succeededDeletes } from '../support/force-delete.js';
import { create } from '../support/ipam.js';

test(
  'a forced port delete leaves a changelog row and an event for every removed record',
  { timeout: 180_000 },
  async () => {
    await withCablingLab(async (lab) => {
      const { api } = lab.owner;
      const uplink = await createPort(api, 'interface', lab.devices.switchA);
      const ipId = await create(api, '/ipam/ip-addresses', { address: '10.92.0.5/24', interfaceId: uplink.id });
      const cable = await createCable(api, uplink, await createPort(api, 'interface', lab.devices.switchB));

      expect(await statusOf(api, 'DELETE', forced(portPath(uplink)), {})).toBe(204);

      expect(await changelogOf([uplink.id, cable.id, ipId])).toEqual(
        expect.arrayContaining([
          { tableName: 'Interface', pk: uplink.id, deleted: true },
          { tableName: 'Cable', pk: cable.id, deleted: true },
          { tableName: 'IpAddress', pk: ipId, deleted: true },
        ]),
      );
      expect(await succeededDeletes(api, uplink.id)).toEqual([
        expect.objectContaining({
          actionKey: 'dcim.delete',
          durability: 'ATOMIC',
          outcome: 'SUCCEEDED',
          metadata: { recordType: 'Interface', forced: true },
        }),
      ]);
      for (const { id, actionKey } of [
        { id: cable.id, actionKey: 'dcim.delete' },
        { id: ipId, actionKey: 'ipam.delete' },
      ]) {
        expect(await succeededDeletes(api, id)).toEqual([
          expect.objectContaining({
            actionKey,
            durability: 'ATOMIC',
            metadata: expect.objectContaining({ cascadeOf: uplink.id }),
          }),
        ]);
      }
    });
  },
);
