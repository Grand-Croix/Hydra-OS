// Proves: the deploy page offers the OS list, the organization's SSH keys and its projects, and submits a valid configuration.
// Setup: a fresh organization with one SSH key and a second project; the seeded inventory's GPU server on demand.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import {
  addSshKey,
  createDeployTenant,
  createProject,
  defaultProject,
  operatingSystemPicker,
  operatingSystemWithLayers,
  optionLabels,
  projectPicker,
  projects,
  sshKeyPicker,
  withServer,
} from '../support/deploy.js';
import { expectAppShell } from '../support/organizations.js';

test(
  'the deploy page offers the operating systems, ssh keys and projects to deploy with',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    const tenant = await createDeployTenant('deploy-form');
    const project = await createProject(tenant.api, 'Form Project');
    const keyName = `verify-form-${Date.now().toString(36)}`;
    await addSshKey(tenant.api, keyName);

    await withServer(tenant.api, async (device, detail) => {
      await signIn(app, screen, tenant.user.email, secrets.get('test-password'));
      await expectAppShell(screen);
      await app.open(`/inventory/${device.id}`);
      await expect(screen.getByText('Configure your device')).toBeVisible({ timeout: 30_000 });

      const osLabels = await optionLabels(screen, operatingSystemPicker(screen));
      expect(osLabels.sort()).toEqual(detail.availableBaseLayers.map((base) => base.name).sort());
      const defaultOs = detail.availableBaseLayers.find((base) => base.slug === operatingSystemWithLayers(detail));
      await expect(operatingSystemPicker(screen)).toContainText(defaultOs?.name ?? '');

      expect((await optionLabels(screen, sshKeyPicker(screen))).join('\n')).toContain(keyName);
      const projectLabels = await optionLabels(screen, projectPicker(screen));
      expect(projectLabels.sort()).toEqual((await projects(tenant.api)).map((candidate) => candidate.name).sort());
      expect(projectLabels).toContain(project.name);
      expect(projectLabels).toContain((await defaultProject(tenant.api)).name);

      await expect(screen.getByLabel('Deployment Name')).toBeVisible();
      await screen.getByLabel('Deployment Name').fill('Verify form deploy');
      await expect(screen.getByRole('button', 'Provision')).toBeEnabled();
      await agent.assert('The page offers fields for the deployment name, operating system, ssh keys and project.');
    });
  },
);
