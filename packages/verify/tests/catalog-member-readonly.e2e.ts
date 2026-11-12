// Proves: a Member sees manufacturers and device models with no create, edit or delete action, and the API refuses their writes.
// Setup: a fresh user who joins the seeded supplier org as Member, and a freshly named manufacturer and device model.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  createDeviceModel,
  createManufacturer,
  deviceModelsOf,
  manufacturersNamed,
  withHardware,
  withSupplierTeammate,
} from '../support/hardware.js';
import { ownerApi } from '../support/organizations.js';
import { signInToApp, statusOf } from '../support/team.js';

test(
  'a member reads manufacturers and device models but cannot change them',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withHardware(async (fixtures) => {
      const owner = await ownerApi();
      const manufacturer = await createManufacturer(owner, fixtures.name('read only maker'));
      const model = await createDeviceModel(owner, manufacturer.id, fixtures.name('read only model'));

      await withSupplierTeammate('member', async (member) => {
        await signInToApp(app, screen, member.user.email, secrets.get('test-password'));
        await app.open('/manufacturers');
        await expect(screen.getByText(manufacturer.name).first()).toBeVisible({ timeout: 30_000 });
        await expect(screen.getByRole('link', 'Create Manufacturer')).toHaveCount(0);
        await app.open(`/manufacturers/${manufacturer.id}/device-models`);
        await expect(screen.getByRole('row').filter({ hasText: model.model })).toBeVisible({ timeout: 30_000 });
        await expect(screen.getByRole('link', 'Edit')).toHaveCount(0);
        await expect(screen.getByRole('link', 'Delete')).toHaveCount(0);

        await app.open('/device-models');
        await expect(screen.getByText(model.model).first()).toBeVisible({ timeout: 30_000 });
        await expect(screen.getByRole('link', 'Create Device Model')).toHaveCount(0);
        await app.open(`/device-models/${model.id}`);
        await expect(screen.getByText(model.model).first()).toBeVisible({ timeout: 30_000 });
        await expect(screen.getByRole('link', 'Edit')).toHaveCount(0);
        await expect(screen.getByRole('link', 'Delete')).toHaveCount(0);
        await agent.assert('The device model page shows its details with no edit or delete action.');

        const blocked = fixtures.name('blocked');
        expect({
          createManufacturer: await statusOf(member.api, 'POST', '/api/v1/manufacturers', { name: blocked }),
          updateManufacturer: await statusOf(member.api, 'PATCH', `/api/v1/manufacturers/${manufacturer.id}`, {
            name: blocked,
          }),
          deleteManufacturer: await statusOf(member.api, 'DELETE', `/api/v1/manufacturers/${manufacturer.id}`, {}),
          createModel: await statusOf(member.api, 'POST', '/api/v1/device-models', {
            manufacturerId: manufacturer.id,
            model: blocked,
          }),
          updateModel: await statusOf(member.api, 'PATCH', `/api/v1/device-models/${model.id}`, { model: blocked }),
          deleteModel: await statusOf(member.api, 'DELETE', `/api/v1/device-models/${model.id}`, {}),
        }).toEqual({
          createManufacturer: 403,
          updateManufacturer: 403,
          deleteManufacturer: 403,
          createModel: 403,
          updateModel: 403,
          deleteModel: 403,
        });
        expect((await manufacturersNamed(owner, manufacturer.name)).map((found) => found.id)).toEqual([
          manufacturer.id,
        ]);
        expect((await deviceModelsOf(owner, manufacturer.id)).map((found) => found.id)).toEqual([model.id]);
      });
    });
  },
);
