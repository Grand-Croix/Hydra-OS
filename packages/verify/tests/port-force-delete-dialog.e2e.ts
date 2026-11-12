// Proves: a cabled port's delete dialog offers to delete it with everything attached, counts what goes with it, and deleting through it removes them.
// Setup: a fresh supplier lab with an interface holding an address and cabled to another interface.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createCable, createPort, portPage, portPath, statusOf, withCablingLab } from '../support/cabling.js';
import { create, expectToast } from '../support/ipam.js';
import { signInToApp } from '../support/team.js';

test(
  'a cabled port is deleted with its cable and address through the cascade in its delete dialog',
  { timeout: 240_000 },
  async ({ app, agent, screen, browser }) => {
    await withCablingLab(async (lab) => {
      const { api } = lab.owner;
      const uplink = await createPort(api, 'interface', lab.devices.switchA);
      const ipId = await create(api, '/ipam/ip-addresses', { address: '10.93.0.5/24', interfaceId: uplink.id });
      const cable = await createCable(api, uplink, await createPort(api, 'interface', lab.devices.switchB));
      await signInToApp(app, screen, lab.owner.user.email, secrets.get('test-password'));

      await app.open(`${portPage(uplink)}/delete`);
      const dialog = screen.getByRole('alertdialog');
      await expect(dialog).toContainText('Disconnect the cable before deleting this port', { timeout: 30_000 });
      await expect(dialog.getByRole('button', 'Delete Interface')).toBeDisabled();
      await expect(dialog.getByRole('listitem')).toHaveText(['1 cable', '1 IP address'], { timeout: 30_000 });
      await agent.assert(
        'The delete dialog says the port has a cable and offers to delete it together with its 1 cable and 1 IP address.',
      );

      await dialog.getByRole('button', 'Delete everything').tap();
      await expectToast(screen, 'Interface deleted');
      await expect(browser).toHaveURL(/\/dcim\/interfaces\/?$/, { timeout: 30_000 });
      expect({
        port: await statusOf(api, 'GET', portPath(uplink)),
        cable: await statusOf(api, 'GET', `/api/v1/dcim/cables/${cable.id}`),
        address: await statusOf(api, 'GET', `/api/v1/ipam/ip-addresses/${ipId}`),
      }).toEqual({ port: 404, cable: 404, address: 404 });
    });
  },
);
