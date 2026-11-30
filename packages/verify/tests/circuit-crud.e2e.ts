// Proves: an Admin creates a circuit with a provider and type, edits it and deletes it, and a duplicate circuit ID is rejected.
// Setup: a fresh Admin of "Hydra OS Org" using the seeded provider and circuit type; the circuit is uniquely named and removed afterwards.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { catalog, freshCid, pickOption, removeCircuitNamed, SEEDED, withOrgMember } from '../support/circuits.js';
import { signInToApp, statusOf } from '../support/team.js';

test(
  'an admin creates, edits and deletes a circuit, and a duplicate circuit id is rejected',
  { timeout: 360_000 },
  async ({ app, agent, screen, browser }) => {
    await withOrgMember('operator', 'admin', async (admin) => {
      const cid = freshCid('crud');
      const ids = await catalog(admin.api);
      try {
        await signInToApp(app, screen, admin.user.email, secrets.get('test-password'));
        await app.open('/circuits/circuits/create');
        await screen.getByLabel('CID').fill(cid);
        await pickOption(screen, 'Provider', SEEDED.provider);
        await pickOption(screen, 'Circuit type', SEEDED.type);
        await screen.getByRole('button', 'Create Circuit').tap();
        await expect(screen.getByRole('heading', cid)).toBeVisible({ timeout: 30_000 });
        const circuitPath = new URL(await browser.url()).pathname;

        await screen.getByRole('main').getByRole('link', 'Edit', { exact: true }).first().tap();
        await screen.getByLabel('Description').fill('Verified transit circuit');
        await screen.getByRole('button', 'Save Changes').tap();
        await expect(screen.getByText('Verified transit circuit')).toBeVisible({ timeout: 30_000 });
        await agent.assert(
          `The circuit ${cid} shows provider ${SEEDED.provider}, type ${SEEDED.type} and the new description.`,
        );

        const duplicate = { cid, providerId: ids.providerId, circuitTypeId: ids.typeId };
        expect(await statusOf(admin.api, 'POST', '/api/v1/circuits/circuits', duplicate)).toBe(409);
        await app.open('/circuits/circuits/create');
        await screen.getByLabel('CID').fill(cid);
        await pickOption(screen, 'Provider', SEEDED.provider);
        await pickOption(screen, 'Circuit type', SEEDED.type);
        await screen.getByRole('button', 'Create Circuit').tap();
        await expect(screen.getByRole('listitem').filter({ hasText: 'Circuit ID must be unique' })).toBeVisible({
          timeout: 30_000,
        });
        await expect(browser).toHaveURL(/\/circuits\/circuits\/create$/);

        await app.open(circuitPath);
        await screen.getByRole('main').getByRole('link', 'Delete', { exact: true }).tap();
        await screen.getByRole('button', 'Delete Circuit').tap();
        await expect(browser).toHaveURL(/\/circuits\/circuits$/, { timeout: 30_000 });
        expect(await statusOf(admin.api, 'GET', `/api/v1${circuitPath}`)).toBe(404);
      } finally {
        await removeCircuitNamed(admin.api, cid);
      }
    });
  },
);
