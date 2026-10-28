// Proves: a base image with no customization artifacts offers no layers, and the layer pickers come and go with the image.
// Setup: a fresh organization; the seeded GPU server on demand, whose catalog mixes a layerless base with layered ones.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import {
  addSshKey,
  createDeployTenant,
  layerOptions,
  named,
  operatingSystemPicker,
  operatingSystemWithLayers,
  pickOption,
  withServer,
} from '../support/deploy.js';
import { expectAppShell } from '../support/organizations.js';

test(
  'a base image without customization artifacts offers no layers to customize',
  { timeout: 300_000 },
  async ({ app, screen }) => {
    const tenant = await createDeployTenant('deploy-bare-os');
    await addSshKey(tenant.api, `verify-bare-${Date.now().toString(36)}`);

    await withServer(tenant.api, async (device, detail) => {
      const bare = detail.availableBaseLayers.find(
        (base) => (detail.availableComponentLayersByBase[base.slug] ?? []).length === 0,
      );
      expect(bare).toBeDefined();
      const layered = detail.availableBaseLayers.find((base) => base.slug === operatingSystemWithLayers(detail));

      await signIn(app, screen, tenant.user.email, secrets.get('test-password'));
      await expectAppShell(screen);
      await app.open(`/inventory/${device.id}`);
      await expect(screen.getByText('Configure your device')).toBeVisible({ timeout: 30_000 });

      await pickOption(screen, operatingSystemPicker(screen), named(bare?.name ?? ''));
      await expect(screen.getByText('OS Customizations')).toHaveCount(0);
      await expect(screen.getByText('Compatibility Reference')).toHaveCount(0);
      for (const layer of ['GPU Framework', 'GPU Driver', 'ML Framework', 'Misc Software']) {
        await expect(screen.getByRole('combobox', layer)).toHaveCount(0);
      }

      await pickOption(screen, operatingSystemPicker(screen), named(layered?.name ?? ''));
      await expect(screen.getByText('OS Customizations')).toBeVisible();
      await expect(screen.getByRole('combobox', 'GPU Driver')).toBeVisible();
      expect(layerOptions(detail, layered?.slug ?? '', 'gpuDriver').length).toBeGreaterThan(0);
    });
  },
);
