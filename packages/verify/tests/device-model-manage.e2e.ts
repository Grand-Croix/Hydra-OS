// Proves: an Owner creates a device model for a manufacturer, finds it on that manufacturer's Device models tab, edits it and deletes it.
// Setup: the seeded supplier Owner and a freshly named manufacturer, removed afterwards.
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { signIn } from '../support/auth.js';
import { createManufacturer, deviceModelsOf, withHardware } from '../support/hardware.js';
import { expectAppShell, ownerApi } from '../support/organizations.js';

test(
  'an owner creates, edits and deletes a device model under its manufacturer',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withHardware(async (fixtures) => {
      const owner = await ownerApi();
      const manufacturer = await createManufacturer(owner, fixtures.name('model maker'));
      const model = fixtures.name('model');
      const credential = credentials.user('owner');
      await signIn(app, screen, credential.username, credential.password);
      await expectAppShell(screen);

      await app.open('/device-models/create');
      await screen.getByRole('combobox', 'Manufacturer').tap();
      await screen.getByPlaceholder('Search manufacturers…').fill(manufacturer.name);
      await screen.getByRole('option', manufacturer.name).tap();
      await screen.getByLabel('Model').fill(model);
      await screen.getByLabel('Height (U)').fill('2');
      await screen.getByRole('button', 'Create Device Model').tap();
      await expect(screen.getByText('Device model created')).toBeVisible({ timeout: 30_000 });
      const [created] = await deviceModelsOf(owner, manufacturer.id);
      if (!created) throw new Error('the device model was not created');

      await app.open(`/manufacturers/${manufacturer.id}/device-models`);
      await expect(screen.getByRole('row').filter({ hasText: model })).toBeVisible({ timeout: 30_000 });
      await agent.assert(`The ${manufacturer.name} Device models tab lists ${model} at 2U.`);

      await app.open(`/device-models/${created.id}/edit`);
      await expect(screen.getByLabel('Model')).toHaveValue(model, { timeout: 30_000 });
      await screen.getByLabel('Form factor').fill('2U');
      await screen.getByRole('button', 'Save Changes').tap();
      await expect(screen.getByText('Device model updated')).toBeVisible({ timeout: 30_000 });
      await app.open(`/device-models/${created.id}`);
      await expect(screen.getByText('2U').first()).toBeVisible({ timeout: 30_000 });

      await app.open(`/device-models/${created.id}/delete`);
      await screen.getByRole('button', 'Delete', { exact: true }).tap();
      await expect(screen.getByText('Device model deleted')).toBeVisible({ timeout: 30_000 });
      expect(await deviceModelsOf(owner, manufacturer.id)).toEqual([]);
    });
  },
);
