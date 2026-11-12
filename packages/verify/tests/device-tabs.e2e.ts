// Proves: Overview, Changelog, Metadata and (unless passive) Interfaces always show; the other tabs show and load only with data.
// Setup: SQL-seeded switch with an interface, console and power port, cables and a rack unit; a cabled, racked patch panel; a bare router.
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { detailPath, type DeviceKind, withDeviceLab } from '../support/devices.js';
import { signInToApp } from '../support/team.js';

const ALL_TABS = [
  'Overview',
  'Interfaces',
  'Console',
  'Power',
  'Front/Rear',
  'Cables',
  'Rack',
  'Changelog',
  'Metadata',
];

test(
  'active devices keep Interfaces, passive ones hide it when empty, and port, cable and rack tabs need data',
  { timeout: 420_000 },
  async ({ app, agent, screen, browser }) => {
    await withDeviceLab(async (lab) => {
      const owner = credentials.user('owner');
      await signInToApp(app, screen, owner.username, owner.password);
      const main = screen.getByRole('main');

      const expectTabs = async (kind: DeviceKind, shown: string[]) => {
        const device = lab.devices[kind].active;
        await app.open(detailPath(kind, device.id));
        await expect(main.getByRole('heading', { name: device.name })).toBeVisible({ timeout: 30_000 });
        for (const tab of ALL_TABS) {
          await expect(main.getByRole('tab', { name: tab, exact: true })).toHaveCount(shown.includes(tab) ? 1 : 0);
        }
      };
      const openTab = async (kind: DeviceKind, tab: string, segment: string) => {
        await main.getByRole('tab', { name: tab, exact: true }).tap();
        await expect(browser).toHaveURL(new RegExp(`${detailPath(kind, lab.devices[kind].active.id, segment)}$`));
      };

      await expectTabs('router', ['Overview', 'Interfaces', 'Changelog', 'Metadata']);

      await expectTabs('switch', [
        'Overview',
        'Interfaces',
        'Console',
        'Power',
        'Cables',
        'Rack',
        'Changelog',
        'Metadata',
      ]);
      await openTab('switch', 'Interfaces', 'interfaces');
      await expect(main.getByText('swp1', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
      await openTab('switch', 'Console', 'console');
      await expect(main.getByText('console0', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
      await openTab('switch', 'Power', 'power');
      await expect(main.getByText('PSU1', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
      await openTab('switch', 'Cables', 'cables');
      await expect(main.getByRole('row')).toHaveCount(3, { timeout: 30_000 });
      await openTab('switch', 'Rack', 'rack');
      await expect(main.getByRole('link', { name: lab.rack.name }).first()).toBeVisible({ timeout: 30_000 });
      await openTab('switch', 'Changelog', 'changelog');
      await expect(main.getByText('No changes recorded for this device')).toBeVisible({ timeout: 30_000 });
      await openTab('switch', 'Metadata', 'metadata');
      await expect(main.getByText(lab.devices.switch.active.id).first()).toBeVisible({ timeout: 30_000 });

      await expectTabs('patchPanel', ['Overview', 'Front/Rear', 'Cables', 'Rack', 'Changelog', 'Metadata']);
      await openTab('patchPanel', 'Front/Rear', 'front-rear');
      await expect(main.getByText('FP-01', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
      await expect(main.getByText('RP-01', { exact: true }).first()).toBeVisible();
      await agent.assert('The patch panel Front/Rear tab lists front port FP-01 mapped to rear port RP-01.');

      await expectTabs('rackBrush', ['Overview', 'Rack', 'Changelog', 'Metadata']);
    });
  },
);
