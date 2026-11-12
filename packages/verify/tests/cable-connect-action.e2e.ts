// Proves: Create Cable on the Connections page opens the cable form, and a port's Connect action opens it with that port as the A side, joining both ports.
// Setup: a fresh supplier lab with a free console port and console server port.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  cablesNamed,
  chooseTermination,
  createPort,
  freshName,
  portPage,
  row,
  withCablingLab,
} from '../support/cabling.js';
import { signInToApp } from '../support/team.js';

test(
  'a port connect action cables it from the prefilled form',
  { timeout: 300_000 },
  async ({ app, browser, screen }) => {
    await withCablingLab(async (lab) => {
      const { switchA, switchB } = lab.devices;
      const consolePort = await createPort(lab.owner.api, 'consolePort', switchA);
      const serverPort = await createPort(lab.owner.api, 'consoleServerPort', switchB);
      const label = freshName('serial');
      await signInToApp(app, screen, lab.owner.user.email, secrets.get('test-password'));

      await app.open('/dcim/connections');
      await screen.getByRole('link', 'Create Cable').tap();
      await expect(browser).toHaveURL(/\/dcim\/cables\/create$/, { timeout: 30_000 });
      await expect(screen.getByText('A-side termination')).toBeVisible();

      await app.open(portPage(consolePort));
      await screen.getByRole('button', 'Connection actions').tap();
      await screen.getByRole('menuitem', 'Connect').tap();
      await expect(browser).toHaveURL(/\/dcim\/cables\/create\?/, { timeout: 30_000 });
      await expect(screen.getByRole('combobox', 'Port').first()).toContainText(consolePort.name, { timeout: 30_000 });
      await screen.getByLabel('Label').fill(label);
      await chooseTermination(screen, 1, switchB, serverPort);
      await screen.getByRole('button', 'Create Cable').tap();
      await expect(row(screen, label)).toBeVisible({ timeout: 30_000 });

      const [cable] = await cablesNamed(lab.owner.api, label);
      expect(cable?.aTermination?.port.id).toBe(consolePort.id);
      expect(cable?.bTermination?.port.id).toBe(serverPort.id);
      await app.open(portPage(serverPort));
      await expect(screen.getByRole('link', label)).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('link', consolePort.name)).toBeVisible();
    });
  },
);
