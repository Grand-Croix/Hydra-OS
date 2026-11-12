// Proves: VLAN IDs outside 1–4094 or outside their group's range are refused, and a global VLAN group can't be edited or deleted.
// Setup: a fresh supplier org with a 100–199 zone group and a global group seeded over SQL.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { randomUUID } from 'node:crypto';
import { create, read, rejection, signInToLab, sql, withIpamLab } from '../support/ipam.js';

test(
  'vlan ids stay in range and global vlan groups are read only',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withIpamLab(async (lab) => {
      const groupId = await create(lab.api, '/ipam/vlan-groups', {
        name: lab.name('group'),
        minVid: 100,
        maxVid: 199,
        zoneId: lab.zone.id,
      });
      const vlan = (vid: number) =>
        rejection(lab.api, 'POST', '/ipam/vlans', { name: lab.name(`vid${vid}`), vid, vlanGroupId: groupId });
      expect((await vlan(0)).status).toBe(400);
      expect((await vlan(4095)).status).toBe(400);
      expect(await vlan(500)).toEqual({
        status: 400,
        message: "VLAN ID 500 is outside the VLAN group's range 100-199",
      });
      const inside = await create(lab.api, '/ipam/vlans', { name: lab.name('inside'), vid: 150, vlanGroupId: groupId });
      expect((await rejection(lab.api, 'PATCH', `/ipam/vlans/${inside}`, { vid: 200 })).status).toBe(400);
      expect((await rejection(lab.api, 'PATCH', `/ipam/vlan-groups/${groupId}`, { maxVid: 120 })).status).toBe(400);

      const globalId = randomUUID();
      const globalName = lab.name('global');
      await sql((client) =>
        client.query(
          `INSERT INTO "VlanGroup" (id, name, "minVid", "maxVid", "updatedAt") VALUES ($1, $2, 2, 4094, NOW())`,
          [globalId, globalName],
        ),
      );
      expect((await rejection(lab.api, 'PATCH', `/ipam/vlan-groups/${globalId}`, { description: 'x' })).status).toBe(
        404,
      );
      expect((await rejection(lab.api, 'DELETE', `/ipam/vlan-groups/${globalId}`, {})).status).toBe(404);

      await signInToLab(app, screen, lab.owner.user.email);
      await app.open('/ipam/vlans/create');
      await screen.getByLabel('Name').fill(lab.name('ui'));
      await screen.getByLabel('VID').fill('4095');
      await screen.getByRole('button', { name: 'Create VLAN' }).tap();
      await expect(screen.getByText('VLAN created')).toHaveCount(0);
      await expect(browser).toHaveURL(/\/ipam\/vlans\/create/);
      expect((await read(lab.api, `/ipam/vlans?search=${lab.name('ui')}`)).data).toEqual([]);

      await app.open(`/ipam/vlan-groups/${globalId}`);
      await expect(screen.getByText('Global').first()).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('main').getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
      await expect(screen.getByRole('main').getByRole('link', { name: 'Delete', exact: true })).toHaveCount(0);
      await agent.assert('The global VLAN group page offers no edit or delete action.');
    });
  },
);
