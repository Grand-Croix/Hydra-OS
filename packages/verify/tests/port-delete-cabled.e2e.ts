// Proves: a port with a cable cannot be deleted, its delete dialog says to disconnect the cable first, and it deletes once the cable is gone.
// Setup: a fresh supplier lab with an interface cabled to side A of a new circuit, and a cabled power port.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  createCable,
  createCircuit,
  createPort,
  portPage,
  portPath,
  readCable,
  statusOf,
  withCablingLab,
} from '../support/cabling.js';
import { signInToApp } from '../support/team.js';

const MESSAGE = 'Disconnect the cable before deleting this port';

test(
  'a cabled port is refused deletion until its cable is disconnected',
  { timeout: 240_000 },
  async ({ app, screen }) => {
    await withCablingLab(async (lab) => {
      const { api } = lab.owner;
      const { switchA, pdu } = lab.devices;
      const circuit = await createCircuit(api);
      const uplink = await createPort(api, 'interface', switchA);
      const handoff = await createCable(api, uplink, circuit.a);
      const psu = await createPort(api, 'powerPort', switchA);
      await createCable(api, psu, await createPort(api, 'powerOutlet', pdu));

      for (const port of [uplink, psu]) {
        const refused = await api.request('DELETE', portPath(port), {});
        expect({ status: refused.status, body: refused.body }).toMatchObject({
          status: 409,
          body: { message: MESSAGE },
        });
        expect(await statusOf(api, 'GET', portPath(port))).toBe(200);
      }
      await signInToApp(app, screen, lab.owner.user.email, secrets.get('test-password'));

      await app.open(`${portPage(uplink)}/delete`);
      const dialog = screen.getByRole('alertdialog');
      await expect(dialog).toContainText(MESSAGE, { timeout: 30_000 });
      await expect(dialog.getByRole('button', 'Delete Interface')).toBeDisabled();

      expect((await readCable(api, handoff.id)).aTermination?.port.id).toBe(uplink.id);
      expect(await statusOf(api, 'DELETE', `/api/v1/dcim/cables/${handoff.id}`, {})).toBe(204);
      await app.open(`${portPage(uplink)}/delete`);
      await screen.getByRole('alertdialog').getByRole('button', 'Delete Interface').tap();
      await expect(screen.getByText('Interface deleted')).toBeVisible({ timeout: 30_000 });
      expect(await statusOf(api, 'GET', portPath(uplink))).toBe(404);
      expect(await statusOf(api, 'DELETE', `/api/v1/circuits/circuits/${circuit.id}`, {})).toBe(204);
    });
  },
);
