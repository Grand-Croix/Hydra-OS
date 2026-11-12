// Proves: the seeded PRIMARY prefix shows on its zone's DHCP page, and the zone can't be cleared from a prefix serving DHCP.
// Setup: the seeded owner reads sim-zone; a fresh supplier org turns DHCP on for a zoned prefix over the API.
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { signOutFromAccountMenu } from '../support/auth.js';
import { choose, create, expectToast, idOf, read, rejection, signInToLab, withIpamLab } from '../support/ipam.js';
import { ownerApi } from '../support/organizations.js';
import { signInToApp } from '../support/team.js';

const DISABLE_FIRST =
  'Cannot remove the zone from a prefix with DHCP enabled. Disable DHCP on this prefix first, then clear the zone.';

test(
  'dhcp prefixes list on their zone and keep their zone while serving',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    const simZone = await idOf(await ownerApi(), '/zones', 'name', 'sim-zone');
    const owner = credentials.user('owner');
    await signInToApp(app, screen, owner.username, owner.password);
    await app.open(`/dcim/zones/${simZone}/network`);
    await expect(screen.getByText('192.168.200.0/24').first()).toBeVisible({ timeout: 30_000 });
    await agent.assert("The zone's DHCP section lists the 192.168.200.0/24 prefix.");
    await signOutFromAccountMenu(screen);

    await withIpamLab(async (lab) => {
      const prefixId = await create(lab.api, '/ipam/prefixes', { prefix: '10.70.0.0/24', zoneId: lab.zone.id });
      const config = await read(lab.api, `/ipam/prefixes/${prefixId}/dhcp/config`);
      const enabled = await rejection(lab.api, 'PUT', `/ipam/prefixes/${prefixId}/dhcp/config`, {
        ...config,
        dhcpMode: 'AUTHORITATIVE',
      });
      expect(enabled.status).toBe(200);
      expect(await rejection(lab.api, 'PATCH', `/ipam/prefixes/${prefixId}`, { zoneId: null })).toEqual({
        status: 400,
        message: DISABLE_FIRST,
      });

      await signInToLab(app, screen, lab.owner.user.email);
      await app.open(`/ipam/prefixes/${prefixId}/edit`);
      await choose(screen, 'Zone', lab.zone.name);
      await screen.getByRole('button', { name: 'Save Changes' }).tap();
      await expectToast(screen, DISABLE_FIRST);
      expect((await read(lab.api, `/ipam/prefixes/${prefixId}`)).zoneId).toBe(lab.zone.id);
    });
  },
);
