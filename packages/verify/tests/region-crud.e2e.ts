// Proves: every supplier lists the regions, and the operator creates, edits and deletes one while a duplicate name in any case is refused.
// Setup: the seeded regions from regions.json, plus one region the operator creates in the browser with a fresh name.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import {
  listRegions,
  randomPoint,
  regionBody,
  regionPage,
  signInAsOperator,
  supplyApi,
  toast,
  withLocations,
} from '../support/facilities.js';

const SEEDED = ['North America', 'Europe', 'Asia', 'South America', 'Africa', 'Oceania', 'Middle East'];

test(
  'the operator creates, edits and deletes a region, and a duplicate name in any case is refused',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    expect((await listRegions(await supplyApi())).map((region) => region.name)).toEqual(expect.arrayContaining(SEEDED));

    await withLocations('region-crud', async (locations) => {
      const name = locations.name('region');
      const body = regionBody(name, randomPoint());

      await signInAsOperator(app, screen);
      await app.open('/dcim/regions');
      await expect(screen.getByRole('link', 'North America')).toBeVisible({ timeout: 30_000 });
      await screen.getByRole('link', 'Create Region').tap();
      await screen.getByLabel('Name').fill(name);
      await screen.getByLabel('Centroid latitude').fill(String(body.centroidLat));
      await screen.getByLabel('Centroid longitude').fill(String(body.centroidLng));
      await screen.getByLabel('Boundary (GeoJSON MultiPolygon)').fill(JSON.stringify(body.boundary));
      await screen.getByRole('button', 'Create Region').tap();
      await expect(toast(screen, 'Region created')).toBeVisible({ timeout: 30_000 });
      const [created] = await listRegions(locations.api, name);
      if (!created) throw new Error('the region was not created');
      expect(created.name).toBe(name);

      await app.open(regionPage(created));
      await screen.getByRole('link', 'Edit').tap();
      await screen.getByLabel('Description').fill('Edited by the region verification');
      await screen.getByRole('button', 'Save Changes').tap();
      await expect(toast(screen, 'Region updated')).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByText('Edited by the region verification')).toBeVisible();

      await app.open('/dcim/regions/create');
      await screen.getByLabel('Name').fill(name.toUpperCase());
      await screen.getByLabel('Boundary (GeoJSON MultiPolygon)').fill(JSON.stringify(body.boundary));
      await screen.getByRole('button', 'Create Region').tap();
      await expect(toast(screen, 'A region with this name already exists')).toBeVisible({ timeout: 30_000 });
      await agent.assert('The second region was refused because a region with that name already exists.');
      expect((await listRegions(locations.api, name)).map((region) => region.id)).toEqual([created.id]);

      await app.open(regionPage(created));
      await screen.getByRole('link', 'Delete').tap();
      await screen.getByRole('alertdialog').getByRole('button', 'Delete Region').tap();
      await expect(toast(screen, 'Region deleted')).toBeVisible({ timeout: 30_000 });
      expect(await listRegions(locations.api, name)).toEqual([]);
    });
  },
);
