// Proves: decommissioning a device asks first, moves it to its type's Decommissioned list and locks it against edits.
// Setup: a fresh Admin of the seeded supplier and a SQL-seeded CDU.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { DEVICE_TYPES, detailPath, readDevice, withDeviceLab, withSupplierTeammate } from '../support/devices.js';
import { signInToApp, statusOf } from '../support/team.js';

test(
  'decommissioning a device confirms, moves it to Decommissioned and blocks editing',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withDeviceLab(async (lab) => {
      await withSupplierTeammate('admin', async (admin) => {
        const cdu = lab.devices.cdu.active;
        const { path, api } = DEVICE_TYPES.cdu;
        await signInToApp(app, screen, admin.user.email, secrets.get('test-password'));
        const main = screen.getByRole('main');

        await app.open(detailPath('cdu', cdu.id));
        await main.getByRole('link', { name: 'Decommission', exact: true }).tap();
        const dialog = screen.getByRole('alertdialog');
        await expect(dialog).toContainText(`Are you sure you want to decommission ${cdu.name}?`, { timeout: 30_000 });
        await agent.assert(
          'A confirmation dialog asks whether to decommission this CDU, with Cancel and Decommission CDU buttons.',
        );
        await dialog.getByRole('button', { name: 'Cancel' }).tap();
        await expect(dialog).toHaveCount(0);
        expect((await readDevice(admin.api, 'cdu', cdu.id)).deletedAt).toBeNull();

        await main.getByRole('link', { name: 'Decommission', exact: true }).tap();
        await screen.getByRole('alertdialog').getByRole('button', { name: 'Decommission CDU' }).tap();
        await expect(browser).toHaveURL(new RegExp(`${path}$`), { timeout: 30_000 });
        expect((await readDevice(admin.api, 'cdu', cdu.id)).deletedAt).not.toBeNull();

        await app.open(`${path}?pageSize=100`);
        await expect(main.getByRole('link', { name: lab.devices.cdu.far.name, exact: true })).toBeVisible({
          timeout: 30_000,
        });
        await expect(main.getByRole('link', { name: cdu.name, exact: true })).toHaveCount(0);
        await app.open(`${path}/decommissioned?pageSize=100`);
        await expect(main.getByRole('link', { name: cdu.name, exact: true })).toBeVisible({ timeout: 30_000 });

        await app.open(detailPath('cdu', cdu.id));
        await expect(main.getByText('Decommissioned', { exact: true })).toBeVisible({ timeout: 30_000 });
        await expect(main.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
        await expect(main.getByRole('link', { name: 'Decommission', exact: true })).toHaveCount(0);
        await app.open(detailPath('cdu', cdu.id, 'edit'));
        await expect(main.getByText('This CDU has been decommissioned and can no longer be modified.')).toBeVisible({
          timeout: 30_000,
        });
        expect(await statusOf(admin.api, 'PATCH', `${api}/${cdu.id}`, { nickname: 'revived' })).toBe(404);
      });
    });
  },
);
