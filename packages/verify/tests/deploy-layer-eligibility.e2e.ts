// Proves: only hardware-compatible layers are offered, a CUDA choice never leaves an incompatible driver, and the table shows.
// Setup: a fresh organization; the seeded B300 GPU server on demand, whose catalog is the hardware-eligible set.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import {
  addSshKey,
  createDeployTenant,
  layerLabels,
  layerOptions,
  layerPicker,
  named,
  operatingSystemPicker,
  operatingSystemWithLayers,
  optionLabels,
  pickOption,
  requiredDrivers,
  withServer,
} from '../support/deploy.js';
import { expectAppShell } from '../support/organizations.js';

test(
  'only hardware-compatible layers are offered and cuda never leaves an incompatible driver',
  { timeout: 300_000 },
  async ({ app, screen }) => {
    const tenant = await createDeployTenant('deploy-layers');
    await addSshKey(tenant.api, `verify-layers-${Date.now().toString(36)}`);

    await withServer(tenant.api, async (device, detail) => {
      const base = operatingSystemWithLayers(detail);
      await signIn(app, screen, tenant.user.email, secrets.get('test-password'));
      await expectAppShell(screen);
      await app.open(`/inventory/${device.id}`);
      await expect(screen.getByText('Configure your device')).toBeVisible({ timeout: 30_000 });
      await pickOption(screen, operatingSystemPicker(screen), named(baseName(detail, base)));

      await expect(screen.getByText('OS Customizations')).toBeVisible();
      await expect(screen.getByRole('columnheader', 'CUDA Version')).toBeVisible();
      await expect(screen.getByRole('columnheader', 'Minimum Driver Version')).toBeVisible();
      expect(await optionLabels(screen, layerPicker(screen, 'GPU Driver'))).toHaveLength(
        layerOptions(detail, base, 'gpuDriver').length,
      );
      expect(await optionLabels(screen, layerPicker(screen, 'Misc Software'))).toHaveLength(
        layerOptions(detail, base, 'miscSoftware').length,
      );

      const driverLabels = layerLabels(detail, base, 'gpuDriver');
      const cudaLabels = layerLabels(detail, base, 'gpuFramework');
      const cudaValues = layerOptions(detail, base, 'gpuFramework');
      for (const [index, cudaLabel] of cudaLabels.entries()) {
        await pickOption(screen, layerPicker(screen, 'GPU Framework'), named(cudaLabel));
        await expect(layerPicker(screen, 'GPU Framework')).toContainText(cudaLabel);
        const offered = await optionLabels(screen, layerPicker(screen, 'GPU Driver'));
        const allowed = requiredDrivers(detail, base, cudaValues[index] ?? '');
        expect(offered.length).toBeGreaterThan(0);
        for (const driver of offered) {
          expect(driverLabels).toContain(driver);
          if (allowed.length > 0) expect(allowed.some((slug) => driver.endsWith(slug.slice(-3)))).toBe(true);
        }
        await expect(layerPicker(screen, 'GPU Driver')).toBeEnabled();
      }
    });
  },
);

function baseName(detail: Parameters<typeof operatingSystemWithLayers>[0], slug: string): string {
  return detail.availableBaseLayers.find((candidate) => candidate.slug === slug)?.name ?? slug;
}
