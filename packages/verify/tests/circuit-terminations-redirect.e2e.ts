// Proves: the old Terminations page and its sub-paths land on the circuits list, and the sidebar no longer links to it.
// Setup: a fresh Admin of the operator org "Hydra OS Org".
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { SEEDED, withOrgMember } from '../support/circuits.js';
import { signInToApp } from '../support/team.js';

test(
  'the old terminations page lands on the circuits list',
  { timeout: 240_000 },
  async ({ app, agent, screen, browser }) => {
    await withOrgMember('operator', 'admin', async (admin) => {
      await signInToApp(app, screen, admin.user.email, secrets.get('test-password'));

      for (const path of ['/circuits/circuit-terminations', '/circuits/circuit-terminations/a-termination']) {
        await app.open(path);
        await expect(browser).toHaveURL(/\/circuits\/circuits$/, { timeout: 30_000 });
        await expect(screen.getByRole('link', SEEDED.circuit)).toBeVisible({ timeout: 30_000 });
      }

      await expect(screen.getByRole('link', 'Terminations', { exact: true })).toHaveCount(0);
      await agent.assert(`The page lists circuits, including ${SEEDED.circuit}.`);
    });
  },
);
