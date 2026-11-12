// Proves: a supplier that isn't the instance operator sees no create, edit or delete for providers, provider networks or circuit types, and the API refuses those writes.
// Setup: a fresh Admin of "Supply Org" reading the seeded circuit catalog.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { catalog, freshName, SEEDED, slugOf, withOrgMember } from '../support/circuits.js';
import { signInToApp, statusOf } from '../support/team.js';

test(
  'a supplier that is not the operator cannot create, edit or delete the circuit catalog',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withOrgMember('supplier', 'admin', async (admin) => {
      const ids = await catalog(admin.api);
      const name = freshName('catalog');
      const records = [
        {
          path: '/circuits/providers',
          id: ids.providerId,
          name: SEEDED.provider,
          create: 'Create Provider',
          body: { name, slug: slugOf(name) },
        },
        {
          path: '/circuits/provider-networks',
          id: ids.networkId,
          name: SEEDED.network,
          create: 'Create Provider Network',
          body: { name, providerId: ids.providerId },
        },
        {
          path: '/circuits/circuit-types',
          id: ids.typeId,
          name: SEEDED.type,
          create: 'Create Circuit Type',
          body: { name, slug: slugOf(name) },
        },
      ];
      for (const { path, id, body } of records) {
        expect(await statusOf(admin.api, 'POST', `/api/v1${path}`, body)).toBe(403);
        expect(await statusOf(admin.api, 'PATCH', `/api/v1${path}/${id}`, { name })).toBe(403);
        expect(await statusOf(admin.api, 'DELETE', `/api/v1${path}/${id}`, {})).toBe(403);
      }

      await signInToApp(app, screen, admin.user.email, secrets.get('test-password'));
      for (const { path, id, name: record, create } of records) {
        await app.open(`${path}?panel=${id}`);
        const panel = screen.getByRole('dialog');
        await expect(panel.getByText(record).first()).toBeVisible({ timeout: 30_000 });
        await expect(panel.getByRole('link', 'Edit', { exact: true })).toHaveCount(0);
        await expect(screen.getByRole('link', create)).toHaveCount(0);

        await app.open(`${path}/${id}`);
        await expect(screen.getByRole('heading', record).first()).toBeVisible({ timeout: 30_000 });
        const main = screen.getByRole('main');
        await expect(main.getByRole('link', 'Edit', { exact: true })).toHaveCount(0);
        await expect(main.getByRole('link', 'Delete', { exact: true })).toHaveCount(0);

        for (const write of [`${path}/create`, `${path}/${id}/edit`, `${path}/${id}/delete`]) {
          await app.open(write);
          await expect(browser).toHaveURL(new RegExp(`${path}$`), { timeout: 30_000 });
        }
      }
      await agent.assert(`The circuit types list shows ${SEEDED.type} and offers no button to create a circuit type.`);
    });
  },
);
