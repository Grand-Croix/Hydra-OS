// Proves: the Network and Service tuning tabs load for the seed zone.
// Setup: the seeded owner and the seed zone with its seeded prefixes (read only).
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { signIn } from '../support/auth.js';
import { expectAppShell } from '../support/organizations.js';
import { SEED_ZONE } from '../support/zones.js';

test('the seed zone Network and Service tuning tabs load', { timeout: 240_000 }, async ({ app, agent, screen }) => {
  const login = credentials.user('owner');
  await signIn(app, screen, login.username, login.password);
  await expectAppShell(screen);

  await app.open(`/dcim/zones/${SEED_ZONE.id}/network`);
  await expect(screen.getByText('DHCP', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(screen.getByText(/^\d+\.\d+\.\d+\.\d+\/\d+$/).first()).toBeVisible({ timeout: 30_000 });
  await expect(screen.getByText(/Failed to load/)).toHaveCount(0);
  await agent.assert('The Network tab lists the zone prefixes with DHCP switches and a VRRP section.');

  await screen.getByRole('tab', 'Service tuning').tap();
  await expect(screen.getByLabel('DHCP leader poll (ms)')).toBeVisible({ timeout: 30_000 });
  await expect(screen.getByLabel('VRRP gratuitous ARP count')).toBeVisible();
  await expect(screen.getByText(/Failed to load/)).toHaveCount(0);
});
