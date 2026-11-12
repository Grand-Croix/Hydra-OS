// Proves: an Admin can create, rename and delete each of the seven port kinds.
// Setup: a fresh supplier lab with an Admin teammate; every call goes through the API.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import {
  createPort,
  freshName,
  joinLab,
  listedPortIds,
  PORT_KIND_NAMES,
  portPath,
  readPort,
  statusOf,
  withCablingLab,
} from '../support/cabling.js';

test('an admin creates, renames and deletes one port of every kind', { timeout: 180_000 }, async () => {
  await withCablingLab(async (lab) => {
    const admin = await joinLab(lab, 'admin');
    const { panelA, switchA } = lab.devices;
    const rear = await createPort(admin.api, 'rearPort', panelA);

    for (const kind of PORT_KIND_NAMES) {
      const device = kind === 'frontPort' || kind === 'rearPort' ? panelA : switchA;
      const port = await createPort(admin.api, kind, device, kind === 'frontPort' ? { rearPortId: rear.id } : {});
      expect(await listedPortIds(admin.api, kind, device)).toContain(port.id);

      const renamed = freshName('renamed');
      expect(await statusOf(admin.api, 'PATCH', portPath(port), { name: renamed })).toBe(200);
      expect((await readPort(admin.api, port)).name).toBe(renamed);

      expect(await statusOf(admin.api, 'DELETE', portPath(port), {})).toBe(204);
      expect(await statusOf(admin.api, 'GET', portPath(port))).toBe(404);
      expect(await listedPortIds(admin.api, kind, device)).not.toContain(port.id);
    }
  });
});
