// Proves: a region's Zones tab lists the zones whose address falls inside it, and a region with zones can't be deleted.
// Setup: two fresh neighbouring regions in the South Atlantic with one operator zone in each.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import {
  listRegions,
  northOf,
  randomPoint,
  regionPage,
  signInAsOperator,
  toast,
  withLocations,
} from '../support/facilities.js';

test(
  "a region's Zones tab lists the zones inside it, and a region with zones can't be deleted",
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withLocations('region-zones', async (locations) => {
      const centre = randomPoint();
      const region = await locations.createRegion('region', centre);
      await locations.createRegion('neighbour', northOf(centre));
      const inside = await locations.createZone('inside', centre);
      const beyond = await locations.createZone('neighbour', northOf(centre));

      await signInAsOperator(app, screen);
      await app.open(`${regionPage(region)}/zones`);
      await expect(screen.getByRole('link', inside.name)).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('link', beyond.name)).toHaveCount(0);
      await expect(screen.getByText('Zones 1')).toBeVisible();
      await agent.assert(`The Zones tab lists ${inside.name} and nothing else.`);

      await screen.getByRole('link', 'Delete').tap();
      await screen.getByRole('alertdialog').getByRole('button', 'Delete Region').tap();
      await expect(toast(screen, 'Cannot delete region: 1 zone(s) still reference it')).toBeVisible({
        timeout: 30_000,
      });
      expect((await listRegions(locations.api, region.name)).map((listed) => listed.id)).toEqual([region.id]);
    });
  },
);
