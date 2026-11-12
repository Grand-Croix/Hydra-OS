// Proves: deleting a device model a server uses is refused with the reason, and a manufacturer with device models can't be deleted.
// Setup: the seeded supplier Owner, a freshly named manufacturer and device model, and a SQL-seeded server on that model.
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { signIn } from '../support/auth.js';
import {
  createDeviceModel,
  createManufacturer,
  deviceModelsOf,
  manufacturersNamed,
  withHardware,
} from '../support/hardware.js';
import { expectAppShell, ownerApi } from '../support/organizations.js';
import { statusOf } from '../support/team.js';

test(
  'a manufacturer or device model that is in use cannot be deleted',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withHardware(async (fixtures) => {
      const owner = await ownerApi();
      const manufacturer = await createManufacturer(owner, fixtures.name('busy maker'));
      const model = await createDeviceModel(owner, manufacturer.id, fixtures.name('busy model'));
      await fixtures.seedServer(model.id);
      const credential = credentials.user('owner');
      await signIn(app, screen, credential.username, credential.password);
      await expectAppShell(screen);

      await app.open(`/device-models/${model.id}/delete`);
      await screen.getByRole('button', 'Delete', { exact: true }).tap();
      await expect(screen.getByText(/is used by 1 device/).first()).toBeVisible({ timeout: 30_000 });
      await agent.assert('Deleting the device model was refused with a message that a device still uses it.');
      expect((await deviceModelsOf(owner, manufacturer.id)).map((found) => found.id)).toEqual([model.id]);

      await app.open(`/manufacturers/${manufacturer.id}/delete`);
      await expect(screen.getByText(/still makes 1 device model/)).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('button', 'Delete Manufacturer')).toBeDisabled();
      expect(await statusOf(owner, 'DELETE', `/api/v1/manufacturers/${manufacturer.id}`, {})).toBe(409);
      expect((await manufacturersNamed(owner, manufacturer.name)).map((found) => found.id)).toEqual([manufacturer.id]);
    });
  },
);
