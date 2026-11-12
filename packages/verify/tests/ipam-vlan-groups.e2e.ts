// Proves: a zone-scoped VLAN group and a VLAN in it can be created, the VLAN lists on the group's VLANs tab, and both delete.
// Setup: a fresh supplier org with one zone; everything is created and deleted in the UI.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { choose, expectRow, idOf, openTab, rejection, signInToLab, withIpamLab } from '../support/ipam.js';

test('a zone vlan group holds a vlan and both can be deleted', { timeout: 300_000 }, async ({ app, screen }) => {
  await withIpamLab(async (lab) => {
    const groupName = lab.name('group');
    const vlanName = lab.name('vlan');
    await signInToLab(app, screen, lab.owner.user.email);

    await app.open('/ipam/vlan-groups/create');
    await screen.getByLabel('Name').fill(groupName);
    await choose(screen, 'Zone', lab.zone.name);
    await screen.getByLabel('Min VID').fill('100');
    await screen.getByLabel('Max VID').fill('199');
    await screen.getByRole('button', { name: 'Create VLAN Group' }).tap();
    await expect(screen.getByText('VLAN group created')).toBeVisible({ timeout: 30_000 });
    const groupId = await idOf(lab.api, '/ipam/vlan-groups', 'name', groupName);

    await app.open('/ipam/vlans/create');
    await screen.getByLabel('Name').fill(vlanName);
    await screen.getByLabel('VID').fill('150');
    await choose(screen, 'VLAN group', groupName);
    await screen.getByRole('button', { name: 'Create VLAN' }).tap();
    await expect(screen.getByText('VLAN created')).toBeVisible({ timeout: 30_000 });
    const vlanId = await idOf(lab.api, '/ipam/vlans', 'name', vlanName);

    await app.open(`/ipam/vlan-groups/${groupId}`);
    await openTab(screen, 'VLANs');
    await expectRow(screen, vlanName);

    await app.open(`/ipam/vlans/${vlanId}/delete`);
    await screen
      .getByRole('alertdialog')
      .getByRole('button', { name: /^Delete/ })
      .tap();
    await expect(screen.getByText('VLAN deleted')).toBeVisible({ timeout: 30_000 });
    await app.open(`/ipam/vlan-groups/${groupId}/delete`);
    await screen
      .getByRole('alertdialog')
      .getByRole('button', { name: /^Delete/ })
      .tap();
    await expect(screen.getByText('VLAN group deleted')).toBeVisible({ timeout: 30_000 });
    expect((await rejection(lab.api, 'GET', `/ipam/vlan-groups/${groupId}`)).status).toBe(404);
  });
});
