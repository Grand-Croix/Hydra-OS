// Proves: renaming a deployment in its settings persists and shows everywhere the deployment is listed.
// Setup: a fresh org with a SQL-seeded deployment.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import { readDeployment, withDeploymentLab } from '../support/deployments.js';

test(
  'renaming a deployment in its settings persists to the list and the page',
  { timeout: 240_000 },
  async ({ app, agent, screen, browser }) => {
    await withDeploymentLab(async (lab) => {
      const renamed = `verify-renamed-${Date.now().toString(36)}`;
      await signIn(app, screen, lab.user.email, secrets.get('test-password'));
      await expect(browser).toHaveURL(/\/deployments\/?$/, { timeout: 30_000 });

      await app.open(`/deployments/${lab.powered.id}/settings`);
      const nameField = screen.getByRole('textbox', { name: 'Name' });
      await expect(nameField).toHaveValue(lab.powered.nickname, { timeout: 30_000 });
      await nameField.fill(renamed);
      await screen.getByRole('button', { name: 'Save', exact: true }).tap();
      await expect(screen.getByText('Device name updated')).toBeVisible({ timeout: 30_000 });
      await agent.assert('The settings page accepted the new device name and confirmed the update.');

      expect((await readDeployment(lab.api, lab.powered.id)).customer.deviceName).toBe(renamed);

      await app.open('/deployments');
      await expect(screen.getByRole('link', { name: renamed })).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('link', { name: lab.powered.nickname })).toHaveCount(0);
    });
  },
);
