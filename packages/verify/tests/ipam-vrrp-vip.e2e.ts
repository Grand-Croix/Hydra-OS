// Proves: a VRRP VIP saves only on a zoned PRIMARY prefix, and a prefix holding one can't be moved off PRIMARY.
// Setup: a fresh supplier org with a zoned PRIMARY, a zoned MANAGEMENT and a zoneless PRIMARY prefix, each with one address.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { choose, create, expectToast, rejection, signInToLab, withIpamLab } from '../support/ipam.js';

test('a vrrp vip needs a zoned primary prefix and pins its role', { timeout: 300_000 }, async ({ app, screen }) => {
  await withIpamLab(async (lab) => {
    const zoneId = lab.zone.id;
    const primary = await create(lab.api, '/ipam/prefixes', { prefix: '10.61.0.0/24', zoneId, role: 'PRIMARY' });
    const management = await create(lab.api, '/ipam/prefixes', { prefix: '10.62.0.0/24', zoneId, role: 'MANAGEMENT' });
    const zoneless = await create(lab.api, '/ipam/prefixes', { prefix: '10.63.0.0/24', role: 'PRIMARY' });
    const primaryIp = await create(lab.api, '/ipam/ip-addresses', { address: '10.61.0.10/24' });
    await create(lab.api, '/ipam/ip-addresses', { address: '10.62.0.10/24' });
    const zonelessIp = await create(lab.api, '/ipam/ip-addresses', { address: '10.63.0.10/24' });
    await signInToLab(app, screen, lab.owner.user.email);

    await app.open(`/ipam/prefixes/${management}/edit`);
    await choose(screen, 'Virtual IP address', '10.62.0.10');
    await screen.getByRole('button', { name: 'Save', exact: true }).tap();
    await expectToast(screen, 'VRRP VIP requires a PRIMARY-role prefix');

    const vip = (prefixId: string, vrrpVipId: string) =>
      rejection(lab.api, 'POST', `/ipam/prefixes/${prefixId}/vrrp-vip`, { vrrpVipId, bindings: [] });
    expect(await vip(zoneless, zonelessIp)).toEqual({
      status: 400,
      message: 'Prefix must be assigned to a zone before setting a VRRP VIP',
    });
    expect((await vip(primary, primaryIp)).status).toBe(200);
    expect(await rejection(lab.api, 'PATCH', `/ipam/prefixes/${primary}`, { role: 'MANAGEMENT' })).toEqual({
      status: 400,
      message: 'VRRP VIP requires a PRIMARY-role prefix (prefix role: MANAGEMENT)',
    });
  });
});
