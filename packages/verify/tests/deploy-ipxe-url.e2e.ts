// Proves: an iPXE URL typed under one image is dropped when another image is chosen, so a valid submit is not refused for it.
// Setup: a fresh organization with one SSH key; the seeded GPU server on demand.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import {
  addSshKey,
  cloudInitFor,
  createDeployTenant,
  deployedNamed,
  named,
  operatingSystemPicker,
  operatingSystemWithLayers,
  pickOption,
  releaseDeploymentOf,
  sshKeyPicker,
  submitDeploy,
  withServer,
} from '../support/deploy.js';
import { expectAppShell, freshOrganizationName } from '../support/organizations.js';

test(
  'an ipxe url typed for one image is dropped when another image is chosen',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    const tenant = await createDeployTenant('deploy-ipxe-url');
    const keyName = `verify-ipxe-url-${Date.now().toString(36)}`;
    const name = freshOrganizationName('ipxe switch');
    await addSshKey(tenant.api, keyName);

    await withServer(tenant.api, async (device, detail) => {
      const base = detail.availableBaseLayers.find((candidate) => candidate.slug === operatingSystemWithLayers(detail));
      await signIn(app, screen, tenant.user.email, secrets.get('test-password'));
      await expectAppShell(screen);
      await app.open(`/inventory/${device.id}`);
      await expect(screen.getByText('Configure your device')).toBeVisible({ timeout: 30_000 });

      await pickOption(screen, operatingSystemPicker(screen), 'iPXE Custom');
      await screen.getByLabel('iPXE URL').fill('https://example.com/boot.ipxe');
      await agent.assert('The form shows a field for the iPXE URL.');

      await pickOption(screen, operatingSystemPicker(screen), named(base?.name ?? ''));
      await expect(screen.getByLabel('iPXE URL')).toHaveCount(0);

      await screen.getByLabel('Deployment Name').fill(name);
      await pickOption(screen, sshKeyPicker(screen), named(keyName));
      await screen.getByRole('button', /Show Advanced/).tap();
      await screen.getByLabel('Configuration (YAML)').fill(cloudInitFor(name));
      await submitDeploy(screen);
      await expect(screen.getByText('Configure your device')).toHaveCount(0, { timeout: 30_000 });

      const created = await deployedNamed(tenant.api, name);
      expect(created.specs.operating_system).toBe(base?.name);
      expect(created.sshKeys.map((key) => key.name)).toEqual([keyName]);
      await releaseDeploymentOf(created.id);
    });
  },
);
