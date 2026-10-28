// Proves: reprovision opens the deploy form prefilled for this deployment, and confirming sends the request.
// Setup: a fresh org with a SQL-seeded deployment and an SSH key.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import { callsTo, createSshKey, recordDeploymentActions, withDeploymentLab } from '../support/deployments.js';

test(
  'reprovision opens the deploy form prefilled for this deployment and sends the request on confirm',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withDeploymentLab(async (lab) => {
      const sshKeyId = await createSshKey(lab.api);
      const calls = await recordDeploymentActions(browser);
      await signIn(app, screen, lab.user.email, secrets.get('test-password'));
      await expect(browser).toHaveURL(/\/deployments\/?$/, { timeout: 30_000 });

      await app.open(`/deployments/${lab.powered.id}`);
      await screen.getByRole('link', { name: 'Reprovision', exact: true }).tap();
      await expect(browser).toHaveURL(new RegExp(`/deployments/${lab.powered.id}/reprovision$`), { timeout: 30_000 });

      await expect(screen.getByText('Reprovision Deployment', { exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue(lab.powered.nickname);
      await expect(screen.getByRole('combobox', { name: 'Operating System' })).toContainText('Debian 12 (Bookworm)');
      await expect(screen.getByRole('combobox', { name: 'SSH Keys' })).toBeVisible();
      await expect(screen.getByRole('heading', { name: 'SSD' })).toBeVisible();
      await expect(screen.getByText('Disk Count: 1')).toBeVisible();
      await agent.assert(
        'The reprovision form is filled in for this deployment, showing its name, its installed OS and its disk group.',
      );

      const sshKeys = screen.getByRole('combobox', { name: 'SSH Keys' });
      await sshKeys.tap();
      await screen.getByRole('option', { exact: false }).filter({ hasText: 'verify-' }).tap();

      await screen.getByRole('button', { name: 'Reprovision Device', exact: true }).tap();
      const confirm = screen.getByRole('alertdialog', { name: 'Reprovision Device' });
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: 'Reprovision Device', exact: true }).tap();
      await expect(screen.getByText('Device reprovisioned successfully.', { exact: false })).toBeVisible({
        timeout: 30_000,
      });

      const sent = callsTo(calls, `/deployments/${lab.powered.id}/reprovision`);
      expect(sent.map((call) => call.method)).toEqual(['PATCH']);
      expect(sent[0]?.body).toMatchObject({
        deploymentName: lab.powered.nickname,
        operatingSystem: 'debian-12',
        sshKeyIds: [sshKeyId],
      });
    });
  },
);
