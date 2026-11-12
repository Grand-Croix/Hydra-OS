// Proves: a supplier that isn't the operator sees regions, facilities and colocations but can't create, edit, delete, attach or detach.
// Setup: the seeded Supply Org owner against a fresh operator region, facility and colocation with an operator zone attached.
import { test } from '@e2e-dev/web';
import type { Screen } from 'e2e';
import { expect } from 'e2e';
import {
  colocationPage,
  colocationPath,
  colocationZoneNames,
  facilityPage,
  facilityPath,
  listColocations,
  listRegions,
  randomPoint,
  regionBody,
  regionPage,
  regionPath,
  signInAsSupplier,
  supplyApi,
  withLocations,
} from '../support/facilities.js';

async function expectNoWriteControls(screen: Screen, heading: string): Promise<void> {
  await expect(screen.getByRole('heading', heading).first()).toBeVisible({ timeout: 30_000 });
  const main = screen.getByRole('main');
  await expect(main.getByRole('link', /^(Create|Add|Edit|Delete)\b/)).toHaveCount(0);
  await expect(main.getByRole('button', /^(Attach|Detach)\b/)).toHaveCount(0);
}

test(
  "a supplier that isn't the operator can read regions, facilities and colocations but not change them",
  { timeout: 360_000 },
  async ({ app, agent, screen, browser }) => {
    await withLocations('supplier-readonly', async (locations) => {
      const centre = randomPoint();
      const region = await locations.createRegion('region', centre);
      const facility = await locations.createFacility('facility');
      const colocation = await locations.createColocation(facility, 'colocation');
      const zone = await locations.createZone('zone', centre);
      expect(await locations.attachZone(facility, colocation, zone)).toBe(204);
      const supplier = await supplyApi();

      const reads = {
        region: (await supplier.request('GET', regionPath(region))).status,
        facility: (await supplier.request('GET', facilityPath(facility))).status,
        colocation: (await supplier.request('GET', colocationPath(facility, colocation))).status,
      };
      expect(reads).toEqual({ region: 200, facility: 200, colocation: 200 });
      const zones = `${colocationPath(facility, colocation)}/zones`;
      const writes: Record<string, [string, string, unknown]> = {
        createRegion: ['POST', '/api/v1/regions', regionBody(locations.name('supplier region'), randomPoint())],
        editRegion: ['PATCH', regionPath(region), { description: 'supplier edit' }],
        deleteRegion: ['DELETE', regionPath(region), {}],
        createFacility: ['POST', '/api/v1/facilities', { name: locations.name('supplier facility') }],
        editFacility: ['PATCH', facilityPath(facility), { notes: 'supplier edit' }],
        deleteFacility: ['DELETE', facilityPath(facility), {}],
        createColocation: ['POST', `${facilityPath(facility)}/colocations`, { name: locations.name('supplier hall') }],
        editColocation: ['PATCH', colocationPath(facility, colocation), { notes: 'supplier edit' }],
        deleteColocation: ['DELETE', colocationPath(facility, colocation), {}],
        attachZone: ['POST', zones, { zoneId: zone.id, confirmMove: true }],
        detachZone: ['DELETE', `${zones}/${zone.id}`, {}],
      };
      const statuses: Record<string, number> = {};
      for (const [name, [method, path, body]] of Object.entries(writes)) {
        statuses[name] = (await supplier.request(method, path, body)).status;
      }
      expect(statuses).toEqual(Object.fromEntries(Object.keys(writes).map((name) => [name, 403])));
      expect(await listRegions(locations.api, region.name)).toMatchObject([{ id: region.id }]);
      expect(await listColocations(locations.api, facility)).toMatchObject([{ id: colocation.id, notes: null }]);
      expect(await colocationZoneNames(locations.api, facility, colocation)).toEqual([zone.name]);

      await signInAsSupplier(app, screen);
      await app.open('/dcim/regions');
      await expectNoWriteControls(screen, 'Regions');
      await expect(screen.getByRole('link', 'North America')).toBeVisible({ timeout: 30_000 });
      await app.open(regionPage(region));
      await expectNoWriteControls(screen, region.name);
      await app.open('/dcim/facilities');
      await expectNoWriteControls(screen, 'Facilities');
      await app.open(`${facilityPage(facility)}/colocations`);
      await expectNoWriteControls(screen, facility.name);
      await expect(screen.getByRole('link', colocation.name)).toBeVisible({ timeout: 30_000 });
      await app.open(colocationPage(facility, colocation));
      await expectNoWriteControls(screen, colocation.name);
      await agent.assert('The colocation page shows its details with no attach, detach, edit or delete controls.');

      const bounces: Record<string, string> = {
        '/dcim/regions/create': '/dcim/regions',
        [`${regionPage(region)}/edit`]: regionPage(region),
        [`${regionPage(region)}/delete`]: regionPage(region),
        '/dcim/facilities/create': '/dcim/facilities',
        [`${facilityPage(facility)}/edit`]: facilityPage(facility),
        [`${facilityPage(facility)}/delete`]: facilityPage(facility),
        [`${facilityPage(facility)}/colocations/create`]: `${facilityPage(facility)}/colocations`,
        [`${colocationPage(facility, colocation)}/edit`]: colocationPage(facility, colocation),
        [`${colocationPage(facility, colocation)}/delete`]: colocationPage(facility, colocation),
      };
      for (const [from, to] of Object.entries(bounces)) {
        await app.open(from);
        await expect(browser).toHaveURL(new RegExp(`${to}/?$`), { timeout: 30_000 });
        await expect(screen.getByRole('alertdialog')).toHaveCount(0);
      }
    });
  },
);
