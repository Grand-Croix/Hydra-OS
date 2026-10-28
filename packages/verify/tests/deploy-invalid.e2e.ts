// Proves: a deploy missing a name, a key, valid cloud-init or a usable disk size is refused with a message and creates nothing.
// Setup: a fresh organization with one SSH key; the seeded GPU server on demand, opened on its deploy form.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import {
  addSshKey,
  createDeployTenant,
  deployments,
  named,
  pickOption,
  provision,
  refusedOnFreeServer,
  requestFor,
  sshKeyPicker,
  submitDeploy,
  withServer,
} from '../support/deploy.js';
import { expectAppShell } from '../support/organizations.js';

test(
  'a deploy missing a name, a key or valid cloud-init is refused with a message and creates nothing',
  { timeout: 300_000 },
  async ({ app, screen }) => {
    const tenant = await createDeployTenant('deploy-invalid');
    const keyName = `verify-invalid-${Date.now().toString(36)}`;
    await addSshKey(tenant.api, keyName);

    await withServer(tenant.api, async (device) => {
      await signIn(app, screen, tenant.user.email, secrets.get('test-password'));
      await expectAppShell(screen);
      await app.open(`/inventory/${device.id}`);
      await expect(screen.getByText('Configure your device')).toBeVisible({ timeout: 30_000 });

      await submitDeploy(screen);
      await expect(screen.getByText('String must contain at least 1 character(s)')).toBeVisible();
      await expect(screen.getByText('At least one SSH key is required')).toBeVisible();

      await screen.getByLabel('Deployment Name').fill('Verify invalid deploy');
      await pickOption(screen, sshKeyPicker(screen), named(keyName));
      await screen.getByRole('button', /Show Advanced/).tap();
      await screen.getByLabel('Configuration (YAML)').fill('runcmd: [unclosed');
      await submitDeploy(screen);
      await expect(screen.getByText(/Invalid cloud-init YAML/)).toBeVisible();

      await screen.getByLabel('Configuration (YAML)').fill('hostname: verify-invalid\n');
      await screen.getByLabel('Size').fill('1 KiB');
      await submitDeploy(screen);
      await expect(screen.getByText('Size must be at least 8 GB')).toBeVisible();
      expect(await deployments(tenant.api)).toEqual([]);
    });

    const tooSmall = await refusedOnFreeServer(
      tenant.api,
      (detail) =>
        requestFor(tenant, detail, keyName, {
          diskLayouts: detail.defaultDiskLayouts.map((layout) => ({ ...layout, wipe: true, size: 1024 ** 3 })),
        }),
      (deviceId, request) => provision(tenant.api, deviceId, request),
    );
    expect(tooSmall.status).toBe(400);
    expect(tooSmall.message).toContain('below the minimum');
    expect(await deployments(tenant.api)).toEqual([]);
  },
);
