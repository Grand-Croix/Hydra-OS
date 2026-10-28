// Proves: a valid deploy creates a deployment in the chosen project and lists it with a provisioning status.
// Setup: a fresh organization with one SSH key and a second project; the seeded GPU server on demand.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import {
  addSshKey,
  cloudInitFor,
  createDeployTenant,
  createProject,
  deployRow,
  deployedNamed,
  named,
  operatingSystemPicker,
  operatingSystemWithLayers,
  pickOption,
  projectPicker,
  releaseDeploymentOf,
  sshKeyPicker,
  submitDeploy,
  withServer,
} from '../support/deploy.js';
import { expectAppShell, freshOrganizationName } from '../support/organizations.js';

test(
  'a valid deploy lands in the chosen project and is listed as awaiting provisioning',
  { timeout: 300_000 },
  async ({ app, browser, screen }) => {
    const tenant = await createDeployTenant('deploy-submit');
    const project = await createProject(tenant.api, 'Deploy Target');
    const keyName = `verify-submit-${Date.now().toString(36)}`;
    const name = freshOrganizationName('deploy');
    await addSshKey(tenant.api, keyName);

    await withServer(tenant.api, async (device, detail) => {
      const base = detail.availableBaseLayers.find((candidate) => candidate.slug === operatingSystemWithLayers(detail));

      await signIn(app, screen, tenant.user.email, secrets.get('test-password'));
      await expectAppShell(screen);
      await app.open(`/inventory/${device.id}`);
      await expect(screen.getByText('Configure your device')).toBeVisible({ timeout: 30_000 });

      await screen.getByLabel('Deployment Name').fill(name);
      await pickOption(screen, operatingSystemPicker(screen), named(base?.name ?? ''));
      await pickOption(screen, sshKeyPicker(screen), named(keyName));
      await pickOption(screen, projectPicker(screen), project.name);
      await screen.getByRole('button', /Show Advanced/).tap();
      await screen.getByLabel('Configuration (YAML)').fill(cloudInitFor(name));
      await submitDeploy(screen);

      await expect(browser).toHaveURL(new RegExp(`/deployments\\?project=${project.id}`), { timeout: 30_000 });
      const created = await deployedNamed(tenant.api, name);
      const row = deployRow(screen, name);
      await expect(row).toBeVisible({ timeout: 30_000 });
      await expect(row).toContainText('AWAITING APPROVAL');
      await expect(row).toContainText(created.id.slice(-6));

      expect(created.project.id).toBe(project.id);
      expect(created.project.name).toBe(project.name);
      expect(created.deviceId).toBe(device.id);
      expect(created.status.value).toBe('awaiting_approval');
      expect(created.specs.operating_system).toBe(base?.name);
      expect(created.sshKeys.map((key) => key.name)).toEqual([keyName]);
      await releaseDeploymentOf(created.id);
    });
  },
);
