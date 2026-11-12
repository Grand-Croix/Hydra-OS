// Proves: a gateway can be created on a prefix's address, edited and deleted.
// Setup: a fresh supplier org with one /24 and its .1 address created over the API.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { choose, create, read, rejection, signInToLab, withIpamLab } from '../support/ipam.js';

test('a gateway can be created, edited and deleted', { timeout: 300_000 }, async ({ app, screen, browser }) => {
  await withIpamLab(async (lab) => {
    const prefixId = await create(lab.api, '/ipam/prefixes', { prefix: '10.85.0.0/24' });
    await create(lab.api, '/ipam/ip-addresses', { address: '10.85.0.1/24' });
    await signInToLab(app, screen, lab.owner.user.email);

    await app.open('/ipam/gateways/create');
    await choose(screen, 'Prefix', '10.85.0.0/24');
    await choose(screen, 'Gateway IP', '10.85.0.1');
    await screen.getByLabel('Routing Priority').fill('10');
    await screen.getByRole('button', { name: 'Create Gateway' }).tap();
    await expect(screen.getByText('Gateway created')).toBeVisible({ timeout: 30_000 });
    const gateways = await read(lab.api, `/ipam/gateways?prefixId=${prefixId}`);
    const gateway = Array.isArray(gateways.data) ? gateways.data[0] : undefined;
    const gatewayId = typeof gateway?.id === 'string' ? gateway.id : '';
    expect(gatewayId).not.toBe('');

    await app.open(`/ipam/gateways/${gatewayId}/edit`);
    await screen.getByLabel('Routing Priority').fill('20');
    await screen.getByRole('button', { name: 'Save Changes' }).tap();
    await expect(screen.getByText('Gateway updated')).toBeVisible({ timeout: 30_000 });
    expect((await read(lab.api, `/ipam/gateways/${gatewayId}`)).routingPriority).toBe(20);

    await app.open(`/ipam/gateways/${gatewayId}/delete`);
    await screen
      .getByRole('alertdialog')
      .getByRole('button', { name: /^Delete/ })
      .tap();
    await expect(screen.getByText('Gateway deleted')).toBeVisible({ timeout: 30_000 });
    await expect(browser).toHaveURL(/\/ipam\/gateways\/?$/, { timeout: 30_000 });
    expect((await rejection(lab.api, 'GET', `/ipam/gateways/${gatewayId}`)).status).toBe(404);
  });
});
