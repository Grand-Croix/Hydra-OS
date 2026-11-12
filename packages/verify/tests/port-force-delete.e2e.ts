// Proves: every port kind with a cable is still refused a plain delete, and a forced delete removes the port and its cable and frees the far end.
// Setup: a fresh supplier lab with one port of each kind, each cabled to a compatible port on another device.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import {
  createCable,
  createPatchPair,
  createPort,
  type Port,
  portPath,
  readPort,
  statusOf,
  withCablingLab,
} from '../support/cabling.js';
import { forced } from '../support/force-delete.js';

test('a forced delete removes a cabled port of every kind with its cable', { timeout: 240_000 }, async () => {
  await withCablingLab(async (lab) => {
    const { api } = lab.owner;
    const { switchA, switchB, pdu, panelA, panelB } = lab.devices;
    const pairs: Array<[Port, Port]> = [
      [await createPort(api, 'interface', switchA), await createPort(api, 'interface', switchB)],
      [await createPort(api, 'consolePort', switchA), await createPort(api, 'consoleServerPort', switchB)],
      [await createPort(api, 'consoleServerPort', switchA), await createPort(api, 'consolePort', switchB)],
      [await createPort(api, 'powerPort', switchA), await createPort(api, 'powerOutlet', pdu)],
      [await createPort(api, 'powerOutlet', pdu), await createPort(api, 'powerPort', switchB)],
      [(await createPatchPair(api, panelA)).front, await createPort(api, 'interface', switchB)],
      [await createPort(api, 'rearPort', panelB), await createPort(api, 'interface', switchA)],
    ];

    for (const [port, farEnd] of pairs) {
      const cable = await createCable(api, port, farEnd);
      expect({ type: port.type, plain: await statusOf(api, 'DELETE', portPath(port), {}) }).toEqual({
        type: port.type,
        plain: 409,
      });
      expect(await statusOf(api, 'DELETE', forced(portPath(port)), {})).toBe(204);
      expect({
        type: port.type,
        port: await statusOf(api, 'GET', portPath(port)),
        cable: await statusOf(api, 'GET', `/api/v1/dcim/cables/${cable.id}`),
        farEndCable: (await readPort(api, farEnd)).cable,
      }).toEqual({ type: port.type, port: 404, cable: 404, farEndCable: null });
    }
  });
});
