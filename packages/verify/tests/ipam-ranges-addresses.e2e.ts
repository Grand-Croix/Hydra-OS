// Proves: an address inside a range lists on the range's IP addresses tab, and out-of-prefix or overlapping ranges and duplicate addresses are refused.
// Setup: a fresh supplier org with a VRF prefix holding one range; the address is created in the UI.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { create, expectRow, expectToast, openTab, rejection, signInToLab, withIpamLab } from '../support/ipam.js';

test(
  'ip ranges list their addresses and refuse bad bounds or duplicates',
  { timeout: 300_000 },
  async ({ app, screen }) => {
    await withIpamLab(async (lab) => {
      const vrfId = await create(lab.api, '/ipam/vrfs', { name: lab.name('vrf') });
      const prefixId = await create(lab.api, '/ipam/prefixes', { prefix: '10.80.0.0/24', vrfId });
      const rangeId = await create(lab.api, '/ipam/ip-ranges', { prefixId, start: '10.80.0.100', end: '10.80.0.150' });
      await signInToLab(app, screen, lab.owner.user.email);

      await app.open(`/ipam/ip-addresses/create?vrfId=${vrfId}&prefixId=${prefixId}`);
      await screen.getByLabel('Address').fill('10.80.0.120/24');
      await screen.getByRole('button', { name: 'Create IP Address' }).tap();
      await expect(screen.getByText('IP address created')).toBeVisible({ timeout: 30_000 });
      await app.open(`/ipam/ip-ranges/${rangeId}`);
      await openTab(screen, 'IP addresses');
      await expectRow(screen, '10.80.0.120');

      await app.open(`/ipam/ip-addresses/create?vrfId=${vrfId}&prefixId=${prefixId}`);
      await screen.getByLabel('Address').fill('10.80.0.120/24');
      await screen.getByRole('button', { name: 'Create IP Address' }).tap();
      await expectToast(screen, 'IP address already exists in this VRF');

      const range = (start: string, end: string) =>
        rejection(lab.api, 'POST', '/ipam/ip-ranges', { prefixId, start, end });
      expect(await range('10.81.0.1', '10.81.0.9')).toEqual({
        status: 400,
        message: 'IP range bounds must both be within the parent prefix',
      });
      expect(await range('10.80.0.140', '10.80.0.160')).toEqual({
        status: 409,
        message: 'IP range overlaps existing range',
      });
    });
  },
);
