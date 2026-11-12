// Proves: an Admin's device edits persist, including the description on patch panels and rack brushes.
// Setup: a fresh Admin of the seeded supplier and a SQL-seeded switch, patch panel and rack brush.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  DEVICE_TYPES,
  detailPath,
  readDevice,
  withDeviceLab,
  withSupplierTeammate,
  type DeviceKind,
} from '../support/devices.js';
import { signInToApp } from '../support/team.js';

test(
  'an admin edits a device and the change persists, descriptions included',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withDeviceLab(async (lab) => {
      await withSupplierTeammate('admin', async (admin) => {
        await signInToApp(app, screen, admin.user.email, secrets.get('test-password'));
        const main = screen.getByRole('main');

        const edit = async (kind: DeviceKind, field: 'Nickname' | 'Description', value: string) => {
          const { id } = lab.devices[kind].active;
          await app.open(detailPath(kind, id));
          await main.getByRole('link', { name: 'Edit', exact: true }).first().tap();
          await expect(browser).toHaveURL(new RegExp(`${detailPath(kind, id, 'edit')}$`), { timeout: 30_000 });
          const input = main.getByRole('textbox', { name: field });
          await expect(input).toBeVisible({ timeout: 30_000 });
          await input.fill(value);
          await main.getByRole('button', { name: 'Save Changes' }).tap();
          await expect(screen.getByText(`${DEVICE_TYPES[kind].label} updated`, { exact: false })).toBeVisible({
            timeout: 30_000,
          });
          await expect(browser).toHaveURL(new RegExp(`${detailPath(kind, id)}$`), { timeout: 30_000 });
        };

        const nickname = `verify-nick-${lab.tag}`;
        await edit('switch', 'Nickname', nickname);
        await expect(main.getByRole('heading', { name: nickname })).toBeVisible({ timeout: 30_000 });
        expect((await readDevice(admin.api, 'switch', lab.devices.switch.active.id)).nickname).toBe(nickname);

        for (const kind of ['patchPanel', 'rackBrush'] satisfies DeviceKind[]) {
          const description = `Carries row ${lab.tag} uplinks.`;
          await edit(kind, 'Description', description);
          await expect(main.getByText(description)).toBeVisible({ timeout: 30_000 });
          expect((await readDevice(admin.api, kind, lab.devices[kind].active.id)).description).toBe(description);
        }
        await app.open(detailPath('rackBrush', lab.devices.rackBrush.active.id));
        await agent.assert(`The rack brush Overview shows the description "Carries row ${lab.tag} uplinks."`);
      });
    });
  },
);
