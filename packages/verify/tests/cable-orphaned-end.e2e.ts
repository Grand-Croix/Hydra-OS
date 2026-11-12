// Proves: a cable whose far port was deleted before cabled ports were protected still opens and disconnects, freeing the circuit on its other end.
// Setup: a fresh supplier lab with an interface cabled to side A of a new circuit, then the interface row removed over SQL.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  createCable,
  createCircuit,
  createPort,
  readCable,
  removeInterfaceUnderCable,
  statusOf,
  withCablingLab,
} from '../support/cabling.js';
import { signInToApp } from '../support/team.js';

test(
  'a cable left pointing at a deleted port can still be disconnected',
  { timeout: 240_000 },
  async ({ app, browser, screen }) => {
    await withCablingLab(async (lab) => {
      const { api } = lab.owner;
      const circuit = await createCircuit(api);
      const uplink = await createPort(api, 'interface', lab.devices.switchA);
      const cable = await createCable(api, uplink, circuit.a);
      await removeInterfaceUnderCable(uplink);

      expect((await readCable(api, cable.id)).aTermination).toBeNull();
      expect(await statusOf(api, 'DELETE', `/api/v1/circuits/circuits/${circuit.id}`, {})).toBe(409);
      await signInToApp(app, screen, lab.owner.user.email, secrets.get('test-password'));

      await app.open(`/dcim/cables/${cable.id}`);
      await expect(screen.getByText('No termination')).toBeVisible({ timeout: 30_000 });
      await screen.getByRole('link', 'Disconnect').tap();
      await screen.getByRole('alertdialog').getByRole('button', 'Disconnect').tap();
      await expect(browser).toHaveURL(/\/dcim\/cables$/, { timeout: 30_000 });

      expect(await statusOf(api, 'GET', `/api/v1/dcim/cables/${cable.id}`)).toBe(404);
      expect(await statusOf(api, 'DELETE', `/api/v1/circuits/circuits/${circuit.id}`, {})).toBe(204);
    });
  },
);
