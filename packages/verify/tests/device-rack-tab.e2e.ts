// Proves: a device's Rack tab shows its rack's elevation with that device highlighted.
// Setup: a fresh SQL-seeded rack holding a switch at U40, a patch panel at U39 and a rack brush at U38.
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { detailPath, withDeviceLab } from '../support/devices.js';
import { signInToApp } from '../support/team.js';

test(
  "a device's Rack tab shows the elevation with the device highlighted",
  { timeout: 240_000 },
  async ({ app, agent, screen, browser }) => {
    await withDeviceLab(async (lab) => {
      const owner = credentials.user('owner');
      await signInToApp(app, screen, owner.username, owner.password);
      const { switch: network, patchPanel, rackBrush } = lab.devices;

      await app.open(detailPath('patchPanel', patchPanel.active.id, 'rack'));
      const main = screen.getByRole('main');
      await expect(main.getByRole('link', { name: lab.rack.name }).first()).toBeVisible({ timeout: 30_000 });
      const front = main.getByRole('figure', { name: 'Front' });
      for (const [device, unit] of [
        [network.active.name, 'U40'],
        [patchPanel.active.name, 'U39'],
        [rackBrush.active.name, 'U38'],
      ] satisfies [string, string][]) {
        const chip = front.getByRole('link', { name: device });
        await expect(chip).toBeVisible({ timeout: 30_000 });
        await chip.hover();
        await expect(screen.getByText(`${unit} · Front`, { exact: true }).first()).toBeVisible({ timeout: 10_000 });
      }
      const highlighted = await browser.evaluate(() =>
        [...document.querySelectorAll('main .ring-primary')].map((element) => element.textContent?.trim()),
      );
      expect(highlighted).toEqual([patchPanel.active.name]);
      await agent.assert(
        'The rack drawing shows a switch, a patch panel and a rack brush on the front face, and only the patch panel is outlined.',
      );
    });
  },
);
