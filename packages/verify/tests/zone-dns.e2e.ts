// Proves: the DNS tab saves the zone's resolver settings, and its Domains page lists the zone's domains.
// Setup: the seeded owner on a fresh zone with one API-created domain, deleted with the zone.
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { signIn } from '../support/auth.js';
import { expectAppShell } from '../support/organizations.js';
import { createDomain, dnsResolvers, withZone } from '../support/zones.js';

test(
  'the DNS tab saves resolver settings and the Domains page lists the zone domains',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withZone('dns', async (zone, owner) => {
      const domain = `${zone.name}.lan`;
      await createDomain(owner, zone.id, domain);
      const login = credentials.user('owner');
      await signIn(app, screen, login.username, login.password);
      await expectAppShell(screen);
      await app.open(`/dcim/zones/${zone.id}/dns`);

      await expect(screen.getByLabel('Upstream resolvers')).toBeVisible({ timeout: 30_000 });
      await screen.getByLabel('Upstream resolvers').fill('9.9.9.9, 1.1.1.1');
      await screen.getByRole('button', 'Save DNS Config').tap();
      await expect(screen.getByText('DNS configuration updated')).toBeVisible({ timeout: 30_000 });
      await browser.reload();
      await expect(screen.getByLabel('Upstream resolvers')).toHaveValue('9.9.9.9, 1.1.1.1', { timeout: 30_000 });
      expect(await dnsResolvers(owner, zone.id)).toEqual(['9.9.9.9', '1.1.1.1']);

      await screen.getByRole('tab', 'Domains').tap();
      await expect(browser).toHaveURL(new RegExp(`/dcim/zones/${zone.id}/dns/domains$`), { timeout: 30_000 });
      await expect(screen.getByRole('row').filter({ hasText: domain })).toContainText('FORWARD', { timeout: 30_000 });
      await agent.assert(`The zone DNS Domains page lists ${domain} as a forward domain.`);
    });
  },
);
