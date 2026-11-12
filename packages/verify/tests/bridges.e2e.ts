// Proves: Bridges lists the org's bridges with status, online/leader, type, interface count and zone; a bridge's Interfaces and Netplan tabs show its detail; the zone's Overview lists its own bridges.
// Setup: the seeded owner with the seed zone's bridges (45-zone.py and the running spoke), read only.
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { signIn } from '../support/auth.js';
import { expectAppShell, ownerApi } from '../support/organizations.js';
import { bridges, SEED_ZONE } from '../support/zones.js';

const SEED_BRIDGE = '00000000-0000-0000-0000-000000008000';

test(
  'bridges are listed with their state, and a bridge and its zone show its detail',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    const listed = await bridges(await ownerApi());
    const seeded = listed.find((bridge) => bridge.id === SEED_BRIDGE);
    if (!seeded) throw new Error(`the seed bridge is not listed; found ${listed.map((b) => b.name).join(', ')}`);
    const login = credentials.user('owner');
    await signIn(app, screen, login.username, login.password);
    await expectAppShell(screen);

    await app.open('/dcim/bridges');
    for (const bridge of listed.filter((candidate) => candidate.zone?.id === SEED_ZONE.id)) {
      const row = screen.getByRole('row').filter({ hasText: bridge.name });
      await expect(row).toContainText(new RegExp(bridge.status ?? '', 'i'), { timeout: 30_000 });
      await expect(row).toContainText(bridge.online ? /online/i : /offline/i);
      await expect(row.getByText('Leader')).toHaveCount(bridge.is_leader ? 1 : 0);
      await expect(row).toContainText(new RegExp(bridge.type ?? '', 'i'));
      await expect(row.getByRole('cell', { name: String(bridge.interfaces.length), exact: true })).toBeVisible();
      await expect(row).toContainText(SEED_ZONE.name);
    }
    await agent.assert(
      'The bridges table shows each bridge with its status, online state, type, interface count and zone.',
    );

    await app.open(`/dcim/bridges/${SEED_BRIDGE}/interfaces`);
    for (const nic of seeded.interfaces) {
      await expect(screen.getByRole('row').filter({ hasText: nic.mac_address ?? nic.name })).toContainText(nic.name, {
        timeout: 30_000,
      });
    }
    await screen.getByRole('tab', 'Netplan').tap();
    await expect(screen.getByText(/192\.168\.200\.2\/24/).first()).toBeVisible({ timeout: 30_000 });
    await agent.assert('The Netplan tab shows the bridge network configuration as YAML.');

    await app.open(`/dcim/zones/${SEED_ZONE.id}`);
    for (const bridge of listed) {
      const inZone = bridge.zone?.id === SEED_ZONE.id ? 1 : 0;
      await expect(screen.getByRole('link', { name: bridge.name, exact: true })).toHaveCount(inZone, {
        timeout: 30_000,
      });
    }
  },
);
