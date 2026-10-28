// Proves: a deployment's page shows its server, operating system, IP addresses and current status.
// Setup: a fresh org with SQL-seeded deployments.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import { withDeploymentLab } from '../support/deployments.js';

test(
  "a deployment's page shows its name, operating system, IP address and status",
  { timeout: 240_000 },
  async ({ app, agent, screen, browser }) => {
    await withDeploymentLab(async (lab) => {
      await signIn(app, screen, lab.user.email, secrets.get('test-password'));
      await expect(browser).toHaveURL(/\/deployments\/?$/, { timeout: 30_000 });

      await app.open(`/deployments/${lab.powered.id}`);
      await expect(browser).toHaveTitle(new RegExp(`${lab.powered.nickname} \\|`), { timeout: 30_000 });
      await expect(screen.getByText(lab.powered.nickname, { exact: true }).first()).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByText('Provisioned', { exact: true }).first()).toBeVisible();
      await expect(screen.getByText('Running', { exact: true }).first()).toBeVisible();
      await expect(screen.getByText(`ID: ${lab.powered.id}`)).toBeVisible();
      await expect(screen.getByText('Operating System')).toBeVisible();
      await expect(screen.getByText('Debian 12 (Bookworm)').first()).toBeVisible();
      await expect(screen.getByText(lab.powered.ipv4).first()).toBeVisible();
      await expect(screen.getByText(`ssh debian@${lab.powered.ipv4}`)).toBeVisible();
      await expect(screen.getByRole('heading', { name: 'CPU' })).toBeVisible();
      await expect(screen.getByText('Verify Xeon Platinum')).toBeVisible();
      await expect(screen.getByText('64 GB')).toBeVisible();
      await expect(screen.getByRole('link', { name: 'Power Control', exact: true })).toBeVisible();
      await expect(screen.getByRole('link', { name: 'Reprovision', exact: true })).toBeVisible();
      await expect(screen.getByRole('link', { name: 'Rescue Mode', exact: true })).toBeVisible();
      await agent.assert(
        'The deployment page shows its status, running power state, operating system, IPv4 address, SSH command and hardware specifications.',
      );

      await app.open(`/deployments/${lab.rescuing.id}`);
      await expect(screen.getByText(lab.rescuing.nickname, { exact: true }).first()).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByText('Brokkr Live OS Bundle').first()).toBeVisible();
      await expect(screen.getByRole('link', { name: 'Exit Rescue Mode' })).toBeVisible();
    });
  },
);
