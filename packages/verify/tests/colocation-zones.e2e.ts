// Proves: attaching a zone lists it on the colocation's Zones tab, moving it from another colocation asks first, and detaching removes it.
// Setup: a fresh facility with two colocations and one fresh operator zone, all attached and moved in the browser.
import { test } from '@e2e-dev/web';
import type { Screen } from 'e2e';
import { expect } from 'e2e';
import {
  colocationPage,
  colocationZoneNames,
  randomPoint,
  signInAsOperator,
  toast,
  withLocations,
} from '../support/facilities.js';

async function pickZone(screen: Screen, name: string): Promise<void> {
  const dialog = screen.getByRole('dialog', 'Attach Zone');
  await dialog.getByRole('combobox', 'Zone').tap({ timeout: 30_000 });
  await screen.getByPlaceholder('Search zones…').fill(name);
  await screen.getByRole('option', name).tap({ timeout: 30_000 });
  await dialog.getByRole('button', 'Attach Zone').tap();
}

test(
  'a zone attaches to a colocation, moves to another only after confirming, and detaches',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withLocations('colocation-zones', async (locations) => {
      const facility = await locations.createFacility('facility');
      const first = await locations.createColocation(facility, 'first');
      const second = await locations.createColocation(facility, 'second');
      const zone = await locations.createZone('zone', randomPoint());

      await signInAsOperator(app, screen);
      await app.open(colocationPage(facility, first));
      await screen.getByRole('button', 'Attach Zone').tap({ timeout: 30_000 });
      await pickZone(screen, zone.name);
      await expect(toast(screen, 'Zone attached')).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('row').filter({ hasText: zone.name })).toBeVisible({ timeout: 30_000 });

      await app.open(colocationPage(facility, second));
      await screen.getByRole('button', 'Attach Zone').tap({ timeout: 30_000 });
      await pickZone(screen, zone.name);
      const move = screen.getByRole('alertdialog', 'Move this zone?');
      await expect(move).toContainText(first.name, { timeout: 30_000 });
      await agent.assert(`A prompt asks to move the zone out of ${first.name} before attaching it here.`);
      expect(await colocationZoneNames(locations.api, facility, first)).toEqual([zone.name]);
      await move.getByRole('button', 'Move Zone').tap();
      await expect(toast(screen, 'Zone attached')).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('row').filter({ hasText: zone.name })).toBeVisible({ timeout: 30_000 });
      expect(await colocationZoneNames(locations.api, facility, first)).toEqual([]);

      await screen.getByRole('button', `Detach ${zone.name}`).tap();
      await screen.getByRole('alertdialog', 'Detach zone').getByRole('button', 'Detach').tap();
      await expect(toast(screen, 'Zone detached')).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByText('No zones attached to this colocation')).toBeVisible({ timeout: 30_000 });
      expect(await colocationZoneNames(locations.api, facility, second)).toEqual([]);
    });
  },
);
