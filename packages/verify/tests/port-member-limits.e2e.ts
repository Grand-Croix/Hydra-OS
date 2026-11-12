// Proves: a Member can create ports and cables but cannot edit or delete either, and the app offers them no edit or delete action.
// Setup: a fresh supplier lab with a Member teammate who creates their own ports and cable.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createCable, createPort, joinLab, portPage, portPath, statusOf, withCablingLab } from '../support/cabling.js';
import { signInToApp } from '../support/team.js';

test(
  'a member creates ports and cables but cannot change or remove them',
  { timeout: 300_000 },
  async ({ app, screen }) => {
    await withCablingLab(async (lab) => {
      const member = await joinLab(lab, 'member');
      const a = await createPort(member.api, 'interface', lab.devices.switchA);
      const b = await createPort(member.api, 'interface', lab.devices.switchB);
      const spare = await createPort(member.api, 'interface', lab.devices.switchB);
      const cable = await createCable(member.api, a, b);
      const cablePath = `/api/v1/dcim/cables/${cable.id}`;

      expect({
        renamePort: await statusOf(member.api, 'PATCH', portPath(a), { name: 'renamed' }),
        deletePort: await statusOf(member.api, 'DELETE', portPath(a), {}),
        markCable: await statusOf(member.api, 'PATCH', cablePath, { status: 'PLANNED' }),
        deleteCable: await statusOf(member.api, 'DELETE', cablePath, {}),
        connectCable: await statusOf(member.api, 'PUT', `${cablePath}/terminations/B`, {
          type: spare.type,
          id: spare.id,
        }),
      }).toEqual({ renamePort: 403, deletePort: 403, markCable: 403, deleteCable: 403, connectCable: 403 });

      await signInToApp(app, screen, member.user.email, secrets.get('test-password'));
      await app.open(portPage(a));
      await expect(screen.getByRole('link', cable.label)).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('link', 'Trace')).toBeVisible();
      await expect(screen.getByRole('link', 'Edit')).toHaveCount(0);
      await expect(screen.getByRole('link', 'Delete')).toHaveCount(0);
      await expect(screen.getByRole('button', 'Connection actions')).toHaveCount(0);

      await app.open(`/dcim/cables/${cable.id}`);
      await expect(screen.getByRole('link', a.name)).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('link', 'Edit')).toHaveCount(0);
      await expect(screen.getByRole('link', 'Disconnect')).toHaveCount(0);
      await expect(screen.getByRole('button', 'Mark planned')).toHaveCount(0);

      await app.open(portPage(spare));
      await screen.getByRole('button', 'Connection actions').tap();
      await expect(screen.getByRole('menuitem', 'Connect')).toBeVisible();
    });
  },
);
