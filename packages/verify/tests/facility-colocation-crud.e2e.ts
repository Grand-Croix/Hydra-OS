// Proves: the operator creates a facility and a colocation inside it, then edits both.
// Setup: the seeded operator in the browser; the facility and colocation get fresh names and are removed afterwards.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { listColocations, listFacilities, signInAsOperator, toast, withLocations } from '../support/facilities.js';

test(
  'the operator creates and edits a facility and a colocation inside it',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withLocations('facility-crud', async (locations) => {
      const facilityName = locations.name('facility');
      const colocationName = locations.name('colocation');

      await signInAsOperator(app, screen);
      await app.open('/dcim/facilities');
      await screen.getByRole('link', 'Create Facility').first().tap({ timeout: 30_000 });
      await screen.getByLabel('Name').fill(facilityName);
      await screen.getByLabel('Website').fill('https://example.com/verify');
      await screen.getByRole('button', 'Create Facility').tap();
      await expect(toast(screen, 'Facility created')).toBeVisible({ timeout: 30_000 });
      const [facility] = await listFacilities(locations.api, facilityName);
      if (!facility) throw new Error('the facility was not created');
      await expect(browser).toHaveURL(new RegExp(`/dcim/facilities/${facility.id}$`), { timeout: 30_000 });

      await screen.getByRole('link', 'Edit').tap();
      await screen.getByLabel('Operator').fill('Verify Operating Co');
      await screen.getByRole('button', 'Save Changes').tap();
      await expect(toast(screen, 'Facility updated')).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByText('Verify Operating Co').first()).toBeVisible();

      await screen.getByRole('tab', 'Colocations').tap();
      await screen.getByRole('link', 'Add Colocation').tap({ timeout: 30_000 });
      await screen.getByLabel('Name').fill(colocationName);
      await screen.getByRole('button', 'Add Colocation').tap();
      await expect(toast(screen, 'Colocation created')).toBeVisible({ timeout: 30_000 });
      await screen.getByRole('link', colocationName).tap({ timeout: 30_000 });

      await screen.getByRole('link', 'Edit').tap();
      await screen.getByLabel('Name').fill(`${colocationName} edited`);
      await screen.getByLabel('Notes').fill('Hall B, cage 12');
      await screen.getByRole('button', 'Save Changes').tap();
      await expect(toast(screen, 'Colocation updated')).toBeVisible({ timeout: 30_000 });
      await agent.assert(`The colocation page is titled "${colocationName} edited" and its notes say Hall B, cage 12.`);

      expect(await listFacilities(locations.api, facilityName)).toMatchObject([
        { id: facility.id, colocationCount: 1 },
      ]);
      expect((await listColocations(locations.api, facility)).map((colocation) => colocation.name)).toEqual([
        `${colocationName} edited`,
      ]);
    });
  },
);
