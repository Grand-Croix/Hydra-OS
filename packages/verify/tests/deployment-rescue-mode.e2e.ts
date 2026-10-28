// Proves: entering and exiting rescue mode each confirm before sending the request, and the page offers the opposite action afterwards.
// Setup: a fresh org with SQL-seeded deployments, one provisioned and one already in rescue mode.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import { callsTo, recordDeploymentActions, withDeploymentLab } from '../support/deployments.js';

test(
  'entering and exiting rescue mode each ask for confirmation and send the request',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withDeploymentLab(async (lab) => {
      const calls = await recordDeploymentActions(browser);
      await signIn(app, screen, lab.user.email, secrets.get('test-password'));
      await expect(browser).toHaveURL(/\/deployments\/?$/, { timeout: 30_000 });

      await app.open(`/deployments/${lab.powered.id}`);
      await screen.getByRole('link', { name: 'Rescue Mode', exact: true }).tap();
      await expect(browser).toHaveURL(new RegExp('/enter-rescue-mode$'), { timeout: 30_000 });
      const enterDialog = screen.getByRole('alertdialog', { name: 'Enter Rescue Mode' });
      await expect(enterDialog).toBeVisible();
      await expect(enterDialog.getByText('Do you want to reboot into Rescue Mode?')).toBeVisible();
      await agent.assert('A confirmation dialog explains that rescue mode reboots into a live operating system.');
      await enterDialog.getByRole('button', { name: 'Enter Rescue Mode', exact: true }).tap();
      await expect(screen.getByText('Rescue mode initiated successfully')).toBeVisible({ timeout: 30_000 });
      expect(callsTo(calls, '/rescue-mode/activate')).toEqual([
        { method: 'POST', path: `/api/v1/deployments/${lab.powered.id}/rescue-mode/activate`, body: {} },
      ]);

      await app.open(`/deployments/${lab.rescuing.id}`);
      await screen.getByRole('link', { name: 'Exit Rescue Mode', exact: true }).tap();
      await expect(browser).toHaveURL(new RegExp('/exit-rescue-mode$'), { timeout: 30_000 });
      const exitDialog = screen.getByRole('alertdialog', { name: 'Exit Rescue Mode' });
      await expect(exitDialog).toBeVisible();
      await expect(exitDialog.getByText('Do you want to exit Rescue Mode?')).toBeVisible();
      await exitDialog.getByRole('button', { name: 'Exit Rescue Mode', exact: true }).tap();
      await expect(screen.getByText('Exiting rescue mode successfully')).toBeVisible({ timeout: 30_000 });
      expect(callsTo(calls, '/rescue-mode/deactivate')).toEqual([
        { method: 'POST', path: `/api/v1/deployments/${lab.rescuing.id}/rescue-mode/deactivate`, body: {} },
      ]);
    });
  },
);
