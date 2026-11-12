// Proves: an IPAM role can be created and deleted, and its Prefixes and IP ranges tabs list the records that use it.
// Setup: a fresh supplier org; a prefix and a range are given the new role over the API.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { create, expectRow, idOf, openTab, rejection, signInToLab, withIpamLab } from '../support/ipam.js';

test('an ipam role lists the prefixes and ranges that use it', { timeout: 300_000 }, async ({ app, screen }) => {
  await withIpamLab(async (lab) => {
    const name = lab.name('role');
    await signInToLab(app, screen, lab.owner.user.email);

    await app.open('/ipam/roles/create');
    await screen.getByLabel('Name').fill(name);
    await screen.getByLabel('Slug').fill(name);
    await screen.getByRole('button', { name: 'Create Role' }).tap();
    await expect(screen.getByText('IPAM role created')).toBeVisible({ timeout: 30_000 });
    const roleId = await idOf(lab.api, '/ipam/roles', 'slug', name);

    const prefixId = await create(lab.api, '/ipam/prefixes', { prefix: '10.86.0.0/24', prefixRoleId: roleId });
    await create(lab.api, '/ipam/ip-ranges', { prefixId, start: '10.86.0.10', end: '10.86.0.20', roleId });

    await app.open(`/ipam/roles/${roleId}`);
    await openTab(screen, 'Prefixes');
    await expectRow(screen, '10.86.0.0/24');
    await openTab(screen, 'IP ranges');
    await expectRow(screen, '10.86.0.10');

    await app.open(`/ipam/roles/${roleId}/delete`);
    await screen
      .getByRole('alertdialog')
      .getByRole('button', { name: /^Delete/ })
      .tap();
    await expect(screen.getByText('IPAM role deleted')).toBeVisible({ timeout: 30_000 });
    expect((await rejection(lab.api, 'GET', `/ipam/roles/${roleId}`)).status).toBe(404);
  });
});
