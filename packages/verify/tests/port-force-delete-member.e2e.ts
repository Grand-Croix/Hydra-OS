// Proves: a Member is not offered the cascade and gets 403 from a forced delete, and a role that can delete ports but not addresses cannot force-delete a port holding one; nothing is removed.
// Setup: a fresh supplier lab with a Member and a custom dcim-only role; the owner cables an interface that holds an address.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createCable, createPort, joinLab, portPage, portPath, statusOf, withCablingLab } from '../support/cabling.js';
import { forced } from '../support/force-delete.js';
import { create } from '../support/ipam.js';
import { addTeammate, createCustomRole, signInToApp } from '../support/team.js';

test(
  'a forced port delete needs delete on every record it removes',
  { timeout: 240_000 },
  async ({ app, agent, screen }) => {
    await withCablingLab(async (lab) => {
      const { api } = lab.owner;
      const uplink = await createPort(api, 'interface', lab.devices.switchA);
      const ipId = await create(api, '/ipam/ip-addresses', { address: '10.94.0.5/24', interfaceId: uplink.id });
      const cable = await createCable(api, uplink, await createPort(api, 'interface', lab.devices.switchB));
      const member = await joinLab(lab, 'member');
      const portsOnly = await createCustomRole(api, 'ports-only', ['dcim:read', 'dcim:delete']);
      const portAdmin = await addTeammate(lab, portsOnly.id);

      for (const teammate of [member, portAdmin]) {
        expect(await statusOf(teammate.api, 'DELETE', forced(portPath(uplink)), {})).toBe(403);
      }
      expect({
        port: await statusOf(api, 'GET', portPath(uplink)),
        cable: await statusOf(api, 'GET', `/api/v1/dcim/cables/${cable.id}`),
        address: await statusOf(api, 'GET', `/api/v1/ipam/ip-addresses/${ipId}`),
      }).toEqual({ port: 200, cable: 200, address: 200 });

      await signInToApp(app, screen, member.user.email, secrets.get('test-password'));
      await app.open(`${portPage(uplink)}/delete`);
      const dialog = screen.getByRole('alertdialog');
      await expect(dialog).toContainText("You don't have permission to delete all of these records.", {
        timeout: 30_000,
      });
      await expect(dialog.getByRole('button', 'Delete everything')).toHaveCount(0);
      await agent.assert('The delete dialog offers the member no way to delete the port and what is attached to it.');
    });
  },
);
