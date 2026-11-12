// Proves: a cable from a port to itself, between incompatible port types, or onto a port that already has a cable is refused and nothing is created.
// Setup: a fresh supplier lab with two cabled interfaces, a free interface and a free power port.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { cableBody, cableIds, createCable, createPort, statusOf, withCablingLab } from '../support/cabling.js';

test('self, incompatible and doubled-up cables are refused', { timeout: 120_000 }, async () => {
  await withCablingLab(async (lab) => {
    const { api } = lab.owner;
    const { switchA, switchB } = lab.devices;
    const cabled = await createPort(api, 'interface', switchA);
    await createCable(api, cabled, await createPort(api, 'interface', switchB));
    const free = await createPort(api, 'interface', switchB);
    const psu = await createPort(api, 'powerPort', switchB);
    const before = await cableIds(api);

    expect({
      toItself: await statusOf(api, 'POST', '/api/v1/dcim/cables', cableBody(free, free)),
      incompatible: await statusOf(api, 'POST', '/api/v1/dcim/cables', cableBody(free, psu)),
      alreadyCabled: await statusOf(api, 'POST', '/api/v1/dcim/cables', cableBody(free, cabled)),
    }).toEqual({ toItself: 400, incompatible: 400, alreadyCabled: 409 });
    expect(await cableIds(api)).toEqual(before);
  });
});
