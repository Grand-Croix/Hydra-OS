// Proves: a forced delete takes what is attached to the port: a rear port's mapped front ports and their cables, an interface's addresses, and a circuit side's cable.
// Setup: a fresh supplier lab with a patch pair whose front port is cabled, and an interface with an address cabled to side A of a new circuit.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import {
  createCable,
  createCircuit,
  createPatchPair,
  createPort,
  portPath,
  statusOf,
  withCablingLab,
} from '../support/cabling.js';
import { forced } from '../support/force-delete.js';
import { create } from '../support/ipam.js';

test('a forced delete removes what is attached to the port', { timeout: 240_000 }, async () => {
  await withCablingLab(async (lab) => {
    const { api } = lab.owner;
    const { switchA, switchB, panelA } = lab.devices;

    const patch = await createPatchPair(api, panelA);
    const patchCable = await createCable(api, patch.front, await createPort(api, 'interface', switchA));
    const refused = await api.request('DELETE', portPath(patch.rear), {});
    expect({ status: refused.status, body: refused.body }).toMatchObject({
      status: 409,
      body: { message: 'Delete the front ports mapped to this rear port before deleting it' },
    });
    expect(await statusOf(api, 'DELETE', forced(portPath(patch.rear)), {})).toBe(204);
    expect({
      rear: await statusOf(api, 'GET', portPath(patch.rear)),
      front: await statusOf(api, 'GET', portPath(patch.front)),
      cable: await statusOf(api, 'GET', `/api/v1/dcim/cables/${patchCable.id}`),
    }).toEqual({ rear: 404, front: 404, cable: 404 });

    const circuit = await createCircuit(api);
    const uplink = await createPort(api, 'interface', switchB);
    const ipId = await create(api, '/ipam/ip-addresses', { address: '10.91.0.5/24', interfaceId: uplink.id });
    const handoff = await createCable(api, uplink, circuit.a);
    expect(await statusOf(api, 'DELETE', forced(portPath(uplink)), {})).toBe(204);
    expect({
      cable: await statusOf(api, 'GET', `/api/v1/dcim/cables/${handoff.id}`),
      address: await statusOf(api, 'GET', `/api/v1/ipam/ip-addresses/${ipId}`),
      circuit: await statusOf(api, 'DELETE', `/api/v1/circuits/circuits/${circuit.id}`, {}),
    }).toEqual({ cable: 404, address: 404, circuit: 204 });
  });
});
