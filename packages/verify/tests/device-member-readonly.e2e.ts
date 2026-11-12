// Proves: a Member can view devices but is offered no edit or decommission, is refused both by the API, and sees no changelog.
// Setup: a fresh Member of the seeded supplier and a SQL-seeded switch.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { DEVICE_TYPES, detailPath, readDevice, withDeviceLab, withSupplierTeammate } from '../support/devices.js';
import { signInToApp, statusOf } from '../support/team.js';

test(
  'a member views a device without edit, decommission or changelog access',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withDeviceLab(async (lab) => {
      await withSupplierTeammate('member', async (member) => {
        const device = lab.devices.switch.active;
        const { api, path } = DEVICE_TYPES.switch;
        await signInToApp(app, screen, member.user.email, secrets.get('test-password'));
        const main = screen.getByRole('main');

        await app.open(detailPath('switch', device.id));
        await expect(main.getByRole('heading', { name: device.name })).toBeVisible({ timeout: 30_000 });
        await expect(main.getByText('Identity', { exact: true })).toBeVisible({ timeout: 30_000 });
        await expect(main.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
        await expect(main.getByRole('link', { name: 'Decommission', exact: true })).toHaveCount(0);
        await agent.assert('The switch page shows its details with no Edit or Decommission action.');

        await app.open(`${path}?pageSize=100&panel=${device.id}`);
        const panel = screen.getByRole('dialog');
        await expect(panel.getByText(device.name).first()).toBeVisible({ timeout: 30_000 });
        await expect(panel.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
        await expect(panel.getByRole('link', { name: 'Decommission', exact: true })).toHaveCount(0);

        await app.open(detailPath('switch', device.id, 'changelog'));
        await expect(main.getByText('You need event log access to see the changelog.')).toBeVisible({
          timeout: 30_000,
        });

        expect(await statusOf(member.api, 'PATCH', `${api}/${device.id}`, { nickname: 'member-edit' })).toBe(403);
        expect(await statusOf(member.api, 'DELETE', `${api}/${device.id}`, {})).toBe(403);
        const stored = await readDevice(member.api, 'switch', device.id);
        expect(stored.nickname).toBeNull();
        expect(stored.deletedAt).toBeNull();
      });
    });
  },
);
