// Proves: an overlapping or /0 prefix is refused on create, and so is moving a prefix into a VRF that already holds an overlap.
// Setup: a fresh supplier org with a /16 in a VRF, the same /24 in two scopes, and a spare VRF holding a /16.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { choose, create, expectToast, rejection, signInToLab, withIpamLab } from '../support/ipam.js';

test('overlapping and /0 prefixes are rejected', { timeout: 300_000 }, async ({ app, screen }) => {
  await withIpamLab(async (lab) => {
    const vrfName = lab.name('vrf');
    const vrfId = await create(lab.api, '/ipam/vrfs', { name: vrfName });
    await create(lab.api, '/ipam/prefixes', { prefix: '10.50.0.0/16', vrfId });
    await signInToLab(app, screen, lab.owner.user.email);

    await app.open('/ipam/prefixes/create');
    await screen.getByLabel('Prefix').fill('10.50.7.0/24');
    await choose(screen, 'VRF', vrfName);
    await screen.getByRole('button', { name: 'Create Prefix' }).tap();
    await expectToast(screen, 'Prefix overlaps existing prefix 10.50.0.0/16');

    await screen.getByLabel('Prefix').fill('0.0.0.0/0');
    await screen.getByRole('button', { name: 'Create Prefix' }).tap();
    await expectToast(screen, 'Prefix cannot have a /0 mask');

    const spareVrfId = await create(lab.api, '/ipam/vrfs', { name: lab.name('spare') });
    await create(lab.api, '/ipam/prefixes', { prefix: '10.60.0.0/16', vrfId: spareVrfId });
    const mover = await create(lab.api, '/ipam/prefixes', { prefix: '10.60.1.0/24', vrfId });
    await create(lab.api, '/ipam/prefixes', { prefix: '10.60.1.0/24' });
    expect(await rejection(lab.api, 'PATCH', `/ipam/prefixes/${mover}`, { vrfId: spareVrfId })).toEqual({
      status: 409,
      message: 'Prefix overlaps existing prefix 10.60.0.0/16',
    });
    expect(await rejection(lab.api, 'PATCH', `/ipam/prefixes/${mover}`, { vrfId: null })).toEqual({
      status: 409,
      message: 'Prefix overlaps existing prefix 10.60.1.0/24',
    });
  });
});
