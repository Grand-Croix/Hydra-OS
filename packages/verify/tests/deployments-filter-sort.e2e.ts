// Proves: the deployment search narrows the table and the device-name sort reorders it.
// Setup: a fresh org with two SQL-seeded deployments in its default project.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import { withDeploymentLab } from '../support/deployments.js';

test(
  'searching filters the deployment table and sorting reorders it',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withDeploymentLab(async (lab) => {
      await signIn(app, screen, lab.user.email, secrets.get('test-password'));
      await expect(browser).toHaveURL(/\/deployments\/?$/, { timeout: 30_000 });

      const onlineRow = screen.getByRole('row').filter({ hasText: lab.powered.nickname });
      const haltedRow = screen.getByRole('row').filter({ hasText: lab.poweredOff.nickname });
      await expect(onlineRow).toBeVisible({ timeout: 30_000 });
      await expect(haltedRow).toBeVisible();

      const search = screen.getByRole('textbox', { name: 'Search deployments...' });
      await search.fill(lab.poweredOff.ipv4);
      await expect(haltedRow).toBeVisible();
      await expect(onlineRow).toHaveCount(0);
      await expect(screen.getByText('1 result')).toBeVisible();
      await agent.assert('Entering an address narrows the table to the matching deployment and reports one result.');

      await search.fill('no-such-deployment');
      await expect(screen.getByText('No deployments matching "no-such-deployment"')).toBeVisible({ timeout: 30_000 });
      await search.fill('');
      await expect(onlineRow).toBeVisible({ timeout: 30_000 });

      const namesInOrder = async (): Promise<string[]> => {
        const firstCells = screen.getByRole('row').filter({ hasText: 'verify-' }).getByRole('link');
        return (await firstCells.allTextContents()).filter((name) => name.startsWith('verify-'));
      };
      await screen.getByRole('button', { name: 'Device Name', exact: true }).tap();
      const ascending = await namesInOrder();
      expect(ascending).toHaveLength(2);
      expect(ascending).toEqual([...ascending].sort((left, right) => left.localeCompare(right)));
      await screen.getByRole('button', { name: 'Device Name', exact: true }).tap();
      expect(await namesInOrder()).toEqual([...ascending].reverse());
    });
  },
);
