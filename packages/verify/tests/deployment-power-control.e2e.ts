// Proves: power on, off and cycle each confirm before sending the request, and the page reports the accepted action.
// Setup: a fresh org with SQL-seeded deployments, one powered on and one powered off.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import { callsTo, recordDeploymentActions, withDeploymentLab } from '../support/deployments.js';

test(
  'power on, off and cycle each ask for confirmation and send the request',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withDeploymentLab(async (lab) => {
      const calls = await recordDeploymentActions(browser);
      await signIn(app, screen, lab.user.email, secrets.get('test-password'));
      await expect(browser).toHaveURL(/\/deployments\/?$/, { timeout: 30_000 });

      await app.open(`/deployments/${lab.poweredOff.id}/power-control`);
      await expect(screen.getByRole('link', { name: 'Power On', exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('button', { name: 'Power Cycle', exact: true })).toBeDisabled();
      await expect(screen.getByRole('button', { name: 'Power Off', exact: true })).toBeDisabled();
      await screen.getByRole('link', { name: 'Power On', exact: true }).tap();
      await expect(browser).toHaveURL(new RegExp('/power-control/on$'), { timeout: 30_000 });
      const onDialog = screen.getByRole('alertdialog', { name: 'Power On Deployment' });
      await expect(onDialog).toBeVisible();
      await expect(
        onDialog.getByText('Powering on the deployment will start the deployment', { exact: false }),
      ).toBeVisible();
      await agent.assert('A confirmation dialog for powering the deployment on is showing.');
      await onDialog.getByRole('button', { name: 'Power On', exact: true }).tap();
      await expect(browser).toHaveURL(new RegExp('/power-control$'), { timeout: 30_000 });
      await expect(screen.getByText('Power On successful')).toBeVisible({ timeout: 30_000 });
      expect(callsTo(calls, '/power-control')).toEqual([
        { method: 'PATCH', path: `/api/v1/deployments/${lab.poweredOff.id}/power-control`, body: { operation: 'on' } },
      ]);

      await app.open(`/deployments/${lab.powered.id}/power-control`);
      await expect(screen.getByRole('link', { name: 'Power Off', exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('button', { name: 'Power On', exact: true })).toBeDisabled();
      await screen.getByRole('link', { name: 'Power Off', exact: true }).tap();
      await expect(browser).toHaveURL(new RegExp('/power-control/off$'), { timeout: 30_000 });
      const offDialog = screen.getByRole('alertdialog', { name: 'Power Off Deployment' });
      await expect(offDialog).toBeVisible();
      await offDialog.getByRole('button', { name: 'Power Off', exact: true }).tap();
      await expect(browser).toHaveURL(new RegExp('/power-control$'), { timeout: 30_000 });
      await expect(screen.getByText('Power Off successful')).toBeVisible({ timeout: 30_000 });
      expect(callsTo(calls, '/power-control')).toEqual([
        { method: 'PATCH', path: `/api/v1/deployments/${lab.poweredOff.id}/power-control`, body: { operation: 'on' } },
        { method: 'PATCH', path: `/api/v1/deployments/${lab.powered.id}/power-control`, body: { operation: 'off' } },
      ]);

      await screen.getByRole('link', { name: 'Power Cycle', exact: true }).tap();
      await expect(browser).toHaveURL(new RegExp('/power-control/power-cycle$'), { timeout: 30_000 });
      const cycleDialog = screen.getByRole('alertdialog', { name: 'Power Cycle Deployment' });
      await expect(cycleDialog).toBeVisible();
      await cycleDialog.getByRole('button', { name: 'Power Cycle', exact: true }).tap();
      await expect(screen.getByText('Power cycle initiated')).toBeVisible({ timeout: 30_000 });
      expect(callsTo(calls, '/power-cycle')).toEqual([
        { method: 'PATCH', path: `/api/v1/deployments/${lab.powered.id}/power-cycle`, body: {} },
      ]);
    });
  },
);
