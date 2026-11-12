// Proves: every device type lists the supplier's devices, narrows them by zone and keeps its own Decommissioned list.
// Setup: the seed DCIM devices plus, per type, an active, an other-zone and a decommissioned SQL-seeded device.
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { DEVICE_KINDS, DEVICE_TYPES, FAR_ZONE, withDeviceLab, zoneFilter } from '../support/devices.js';
import { signInToApp } from '../support/team.js';

test(
  'every device type lists, filters by zone and has its own Decommissioned list',
  { timeout: 600_000 },
  async ({ app, agent, screen }) => {
    await withDeviceLab(async (lab) => {
      const owner = credentials.user('owner');
      await signInToApp(app, screen, owner.username, owner.password);
      const main = screen.getByRole('main');
      const listed = (name: string) => main.getByRole('link', { name, exact: true });

      for (const kind of DEVICE_KINDS) {
        const type = DEVICE_TYPES[kind];
        const { active, far, retired } = lab.devices[kind];
        const otherRetired = lab.devices[kind === 'switch' ? 'router' : 'switch'].retired;

        await app.open(`${type.path}?pageSize=100`);
        await expect(listed(active.name)).toBeVisible({ timeout: 30_000 });
        await expect(listed(far.name)).toBeVisible();
        await expect(listed(type.seeded)).toBeVisible();
        await expect(listed(retired.name)).toHaveCount(0);

        await app.open(`${type.path}?pageSize=100&${zoneFilter(FAR_ZONE)}`);
        await expect(listed(far.name)).toBeVisible({ timeout: 30_000 });
        await expect(listed(active.name)).toHaveCount(0);
        await expect(listed(type.seeded)).toHaveCount(0);

        await app.open(`${type.path}/decommissioned?pageSize=100`);
        await expect(listed(retired.name)).toBeVisible({ timeout: 30_000 });
        await expect(listed(active.name)).toHaveCount(0);
        await expect(listed(otherRetired.name)).toHaveCount(0);
      }
      await agent.assert(
        'The Rack Brushes page has its Decommissioned tab selected, and its table lists rack brushes.',
      );
    });
  },
);
