// Proves: a power outlet links to the power port that feeds it, its picker offers only its own device's power ports, and another device's port is refused.
// Setup: a fresh supplier lab with a PDU holding two inlets and an outlet, and a power port on a switch.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createPort, portPage, portPath, readPort, statusOf, withCablingLab } from '../support/cabling.js';
import { optionLabels, pickOption } from '../support/deploy.js';
import { signInToApp } from '../support/team.js';

test(
  'a power outlet is fed only by a power port on its own device',
  { timeout: 240_000 },
  async ({ app, browser, screen }) => {
    await withCablingLab(async (lab) => {
      const { api } = lab.owner;
      const { pdu, switchA } = lab.devices;
      const inletA = await createPort(api, 'powerPort', pdu);
      const inletB = await createPort(api, 'powerPort', pdu);
      const foreign = await createPort(api, 'powerPort', switchA);
      const outlet = await createPort(api, 'powerOutlet', pdu, { powerPortId: inletA.id });
      await signInToApp(app, screen, lab.owner.user.email, secrets.get('test-password'));

      await app.open(`${portPage(outlet)}/edit`);
      const picker = screen.getByRole('combobox', 'Power port');
      await expect(picker).toContainText(inletA.name, { timeout: 30_000 });
      expect((await optionLabels(screen, picker)).sort()).toEqual([inletA.name, inletB.name].sort());
      await pickOption(screen, picker, inletB.name);
      await screen.getByRole('button', 'Save Changes').tap();
      await expect(browser).toHaveURL(new RegExp(`${portPage(outlet)}$`), { timeout: 30_000 });
      await expect(screen.getByRole('link', inletB.name)).toBeVisible({ timeout: 30_000 });
      expect((await readPort(api, outlet)).powerPort).toMatchObject({ id: inletB.id });

      expect(await statusOf(api, 'PATCH', portPath(outlet), { powerPortId: foreign.id })).toBe(400);
      expect((await readPort(api, outlet)).powerPort).toMatchObject({ id: inletB.id });
    });
  },
);
