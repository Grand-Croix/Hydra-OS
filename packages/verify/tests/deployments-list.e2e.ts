// Proves: the deployments page groups the org's deployments by project and opens a deployment's details panel from its row.
// Setup: a fresh org with two projects holding SQL-seeded deployments.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import { readDeployment, withDeploymentLab } from '../support/deployments.js';

test(
  'the deployments page groups deployments by project and opens the details panel from a row',
  { timeout: 240_000 },
  async ({ app, agent, screen, browser }) => {
    await withDeploymentLab(async (lab) => {
      await signIn(app, screen, lab.user.email, secrets.get('test-password'));
      await expect(browser).toHaveURL(/\/deployments\/?$/, { timeout: 30_000 });

      const defaultProjectTab = screen.getByRole('button', { name: /^Default Project/ });
      await expect(defaultProjectTab).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('button', { name: new RegExp(`^${lab.spareProject.name}`) })).toBeVisible();
      await expect(screen.getByText('2 deployments')).toBeVisible();
      await expect(screen.getByRole('columnheader', 'Device Name')).toBeVisible();
      await expect(screen.getByRole('columnheader', 'Status')).toBeVisible();
      await expect(screen.getByRole('columnheader', 'IPv4')).toBeVisible();
      await expect(screen.getByRole('columnheader', 'Locked')).toBeVisible();
      await agent.assert(
        'The Default Project is selected and its table lists two deployments, each showing a name, a status and an IPv4 address.',
      );

      const spareRow = screen.getByRole('row').filter({ hasText: lab.rescuing.nickname });
      const ownedRow = screen.getByRole('row').filter({ hasText: lab.powered.nickname });
      await expect(ownedRow).toBeVisible();
      await expect(ownedRow.getByRole('cell', { name: lab.powered.ipv4, exact: false })).toBeVisible();
      await expect(ownedRow.getByRole('cell', { name: 'Provisioned', exact: false })).toBeVisible();
      await expect(spareRow).toHaveCount(0);

      await screen.getByRole('button', { name: new RegExp(`^${lab.spareProject.name}`) }).tap();
      await expect(spareRow).toBeVisible({ timeout: 30_000 });
      await expect(ownedRow).toHaveCount(0);

      await spareRow.getByRole('cell', { name: lab.rescuing.ipv4, exact: false }).tap();
      await expect(browser).toHaveURL(new RegExp(`deploymentId=${lab.rescuing.id}`), { timeout: 30_000 });
      const panel = screen.getByRole('dialog', lab.rescuing.nickname);
      await expect(panel).toBeVisible({ timeout: 30_000 });
      await expect(panel.getByText(new RegExp(lab.rescuing.id))).toBeVisible();
      await expect(panel.getByText(new RegExp(lab.rescuing.ipv4)).first()).toBeVisible();
      await expect(panel.getByText('Brokkr Live OS Bundle')).toBeVisible();
      await agent.assert(
        'An open side panel shows this deployment with its id, IPv4 address and rescue operating system.',
      );

      const stored = await readDeployment(lab.api, lab.rescuing.id);
      expect(stored.project.name).toBe(lab.spareProject.name);
      expect(stored.customer.deviceName).toBe(lab.rescuing.nickname);
    });
  },
);
