// Proves: Allocate prefix on a parent creates the next free child of the asked size and lists it on the Child prefixes tab.
// Setup: a fresh supplier org with a /24 container whose first /26 is already allocated over the API.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { create, expectRow, openTab, signInToLab, withIpamLab } from '../support/ipam.js';

test('allocate prefix creates the next free child prefix', { timeout: 300_000 }, async ({ app, screen, browser }) => {
  await withIpamLab(async (lab) => {
    const parentId = await create(lab.api, '/ipam/prefixes', { prefix: '10.40.0.0/24', status: 'CONTAINER' });
    await create(lab.api, `/ipam/prefixes/${parentId}/allocate-prefix`, { targetMask: 26 });
    await signInToLab(app, screen, lab.owner.user.email);

    await app.open(`/ipam/prefixes/${parentId}`);
    await screen.getByRole('button', { name: 'Allocate prefix' }).tap();
    const dialog = screen.getByRole('dialog', { name: 'Allocate next prefix' });
    await dialog.getByLabel('Mask length').fill('26');
    await dialog.getByRole('button', { name: 'Allocate' }).tap();
    await expect(screen.getByText('Allocated 10.40.0.64/26')).toBeVisible({ timeout: 30_000 });
    await expect(browser).not.toHaveURL(new RegExp(parentId), { timeout: 30_000 });
    await expect(screen.getByRole('heading', { name: '10.40.0.64/26' })).toBeVisible({ timeout: 30_000 });

    await app.open(`/ipam/prefixes/${parentId}`);
    await openTab(screen, 'Child prefixes');
    await expectRow(screen, '10.40.0.0/26');
    await expectRow(screen, '10.40.0.64/26');
  });
});
