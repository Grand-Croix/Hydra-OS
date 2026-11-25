// Proves: Zone Controllers lists the org's zone controllers with status, online/leader, type, interface count and zone; a zone controller's Interfaces and Netplan tabs show its detail; the zone's Overview lists its own zone controllers; the retired /dcim/bridges URL lands on /dcim/zctrls.
// Setup: the seeded owner with the seed zone's zone controllers (45-zone.py and the running spoke), read only.
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { signIn } from '../support/auth.js';
import { expectAppShell, ownerApi } from '../support/organizations.js';
import { SEED_ZONE, zctrls } from '../support/zones.js';

const SEED_ZCTRL = '00000000-0000-0000-0000-000000008000';

test(
  'zone controllers are listed with their state, and a zone controller and its zone show its detail',
  { timeout: 300_000 },
  async ({ app, agent, browser, screen }) => {
    const listed = await zctrls(await ownerApi());
    const seeded = listed.find((zctrl) => zctrl.id === SEED_ZCTRL);
    if (!seeded)
      throw new Error(`the seed zone controller is not listed; found ${listed.map((z) => z.name).join(', ')}`);
    const login = credentials.user('owner');
    await signIn(app, screen, login.username, login.password);
    await expectAppShell(screen);

    await app.open('/dcim/zctrls');
    await expect(screen.getByRole('heading', 'Zone Controllers', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(screen.getByRole('tab', 'Zone Controllers')).toBeVisible({ timeout: 30_000 });
    for (const zctrl of listed.filter((candidate) => candidate.zone?.id === SEED_ZONE.id)) {
      const row = screen.getByRole('row').filter({ hasText: zctrl.name });
      await expect(row).toContainText(new RegExp(zctrl.status ?? '', 'i'), { timeout: 30_000 });
      await expect(row).toContainText(zctrl.online ? /online/i : /offline/i);
      await expect(row.getByText('Leader')).toHaveCount(zctrl.is_leader ? 1 : 0);
      await expect(row).toContainText(new RegExp(zctrl.type ?? '', 'i'));
      await expect(row.getByRole('cell', { name: String(zctrl.interfaces.length), exact: true })).toBeVisible();
      await expect(row).toContainText(SEED_ZONE.name);
    }
    await agent.assert(
      'The zone controllers table shows each zone controller with its status, online state, type, interface count and zone.',
    );

    await app.open('/dcim/bridges');
    await expect(browser).toHaveURL(/\/dcim\/zctrls$/, { timeout: 30_000 });

    await app.open(`/dcim/zctrls/${SEED_ZCTRL}/interfaces`);
    for (const nic of seeded.interfaces) {
      await expect(screen.getByRole('row').filter({ hasText: nic.mac_address ?? nic.name })).toContainText(nic.name, {
        timeout: 30_000,
      });
    }
    await screen.getByRole('tab', 'Netplan').tap();
    await expect(screen.getByText(/192\.168\.200\.2\/24/).first()).toBeVisible({ timeout: 30_000 });
    await agent.assert('The Netplan tab shows the zone controller network configuration as YAML.');

    await app.open(`/dcim/zones/${SEED_ZONE.id}`);
    for (const zctrl of listed) {
      const inZone = zctrl.zone?.id === SEED_ZONE.id ? 1 : 0;
      await expect(screen.getByRole('link', { name: zctrl.name, exact: true })).toHaveCount(inZone, {
        timeout: 30_000,
      });
    }
  },
);
