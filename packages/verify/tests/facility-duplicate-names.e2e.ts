// Proves: facility names are unique in any case, and colocation names are unique in any case within one facility only.
// Setup: two fresh facilities, the first with one colocation; the duplicate facility is tried in the browser, the rest over the API.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import {
  colocationPath,
  facilityPath,
  listColocations,
  listFacilities,
  signInAsOperator,
  toast,
  withLocations,
} from '../support/facilities.js';

test(
  'duplicate facility names, and duplicate colocation names within a facility, are refused in any case',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withLocations('facility-dupes', async (locations) => {
      const first = await locations.createFacility('first');
      const second = await locations.createFacility('second');
      const colocation = await locations.createColocation(first, 'hall');

      await signInAsOperator(app, screen);
      await app.open('/dcim/facilities/create');
      await screen.getByLabel('Name').fill(first.name.toUpperCase(), { timeout: 30_000 });
      await screen.getByRole('button', 'Create Facility').tap();
      await expect(toast(screen, 'A facility with this name already exists')).toBeVisible({ timeout: 30_000 });
      await agent.assert('The facility was refused because one with that name already exists.');

      const api = locations.api;
      const statuses = {
        facilityRename: (await api.request('PATCH', facilityPath(second), { name: first.name.toLowerCase() })).status,
        colocationCopy: (
          await api.request('POST', `${facilityPath(first)}/colocations`, { name: colocation.name.toUpperCase() })
        ).status,
        colocationRename: (
          await api.request('PATCH', colocationPath(first, await locations.createColocation(first, 'other')), {
            name: colocation.name.toLowerCase(),
          })
        ).status,
        sameNameElsewhere: (await api.request('POST', `${facilityPath(second)}/colocations`, { name: colocation.name }))
          .status,
      };
      expect(statuses).toEqual({
        facilityRename: 409,
        colocationCopy: 409,
        colocationRename: 409,
        sameNameElsewhere: 201,
      });
      expect((await listFacilities(api, first.name)).map((facility) => facility.id)).toEqual([first.id]);
      expect((await listColocations(api, first)).map((listed) => listed.name).sort()).toEqual(
        [colocation.name, locations.name('other')].sort(),
      );
    });
  },
);
