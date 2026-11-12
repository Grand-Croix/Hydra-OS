// Proves: on a cable with an empty end, Connect fills that end, and a cable's status change persists.
// Setup: a fresh supplier lab with a cable between two interfaces whose B end is removed over SQL, like the seed's one-ended cables.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  chooseTermination,
  createCable,
  createPort,
  readCable,
  removeCableEnd,
  withCablingLab,
} from '../support/cabling.js';
import { signInToApp } from '../support/team.js';

test(
  'connect fills the empty end of a cable and its status persists',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withCablingLab(async (lab) => {
      const { api } = lab.owner;
      const { switchA, switchB } = lab.devices;
      const a = await createPort(api, 'interface', switchA);
      const spare = await createPort(api, 'interface', switchB);
      const cable = await createCable(api, a, await createPort(api, 'interface', switchB));
      await removeCableEnd(cable.id, 'B');
      expect((await readCable(api, cable.id)).bTermination).toBeNull();
      await signInToApp(app, screen, lab.owner.user.email, secrets.get('test-password'));

      await app.open(`/dcim/cables/${cable.id}`);
      await expect(screen.getByText('No termination')).toBeVisible({ timeout: 30_000 });
      await screen.getByRole('button', 'Connect').tap();
      await chooseTermination(screen, 0, switchB, spare);
      await screen.getByRole('dialog').getByRole('button', 'Connect').tap();
      await expect(screen.getByRole('link', spare.name)).toBeVisible({ timeout: 30_000 });
      await agent.assert(`Both sides of the cable are connected, the B side to ${spare.name} on ${switchB.name}.`);
      expect((await readCable(api, cable.id)).bTermination?.port.id).toBe(spare.id);

      await screen.getByRole('button', 'Mark planned').tap();
      await expect(screen.getByRole('button', 'Mark connected')).toBeVisible({ timeout: 30_000 });
      expect((await readCable(api, cable.id)).status).toBe('PLANNED');
      await app.open(`/dcim/cables/${cable.id}`);
      await expect(screen.getByRole('button', 'Mark connected')).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByText('Planned').first()).toBeVisible();
    });
  },
);
