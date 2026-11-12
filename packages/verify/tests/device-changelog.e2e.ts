// Proves: a device's Changelog lists the edits made to it, with who made them, to an Owner and an Admin.
// Setup: a fresh Admin of the seeded supplier who edits a SQL-seeded router twice over the API.
import { test } from '@e2e-dev/web';
import { credentials, expect, secrets } from 'e2e';
import { signOutFromAccountMenu } from '../support/auth.js';
import { DEVICE_TYPES, detailPath, withDeviceLab, withSupplierTeammate } from '../support/devices.js';
import { signInToApp, statusOf } from '../support/team.js';

test(
  "a device's changelog shows its edits to the owner and an admin",
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withDeviceLab(async (lab) => {
      await withSupplierTeammate('admin', async (admin) => {
        const router = lab.devices.router.active;
        const path = `${DEVICE_TYPES.router.api}/${router.id}`;
        expect(await statusOf(admin.api, 'PATCH', path, { nickname: `verify-edge-${lab.tag}` })).toBe(200);
        expect(await statusOf(admin.api, 'PATCH', path, { description: 'Edge router for the lab.' })).toBe(200);
        const main = screen.getByRole('main');
        const updates = main.getByRole('row').filter({ hasText: 'Update' });

        const owner = credentials.user('owner');
        await signInToApp(app, screen, owner.username, owner.password);
        await app.open(detailPath('router', router.id, 'changelog'));
        await expect(updates).toHaveCount(2, { timeout: 30_000 });
        await expect(updates.first()).toContainText(admin.user.email);
        await agent.assert('The Changelog lists two Update entries made by the same user, both successful.');

        await signOutFromAccountMenu(screen);
        await signInToApp(app, screen, admin.user.email, secrets.get('test-password'));
        await app.open(detailPath('router', router.id, 'changelog'));
        await expect(updates).toHaveCount(2, { timeout: 30_000 });
      });
    });
  },
);
