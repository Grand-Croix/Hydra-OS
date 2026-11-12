// Proves: the Diagnostics, Jobs, Discovery Runs and Test Runs tabs load and show a server's history, including a job's step logs.
// Setup: read-only against the seeded cpu-1 and its diagnostics history (61-device-diagnostics.py).
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { DISCOVERED_SERVER, openServerTab, signInAsOwner } from '../support/servers.js';

test(
  "a server's diagnostics, jobs, discovery runs and test runs tabs show its history",
  { timeout: 360_000 },
  async ({ app, agent, screen }) => {
    await signInAsOwner(app, screen);
    await openServerTab(app, screen, DISCOVERED_SERVER, 'diagnostics');
    await expect(screen.getByText('Readiness')).toBeVisible({ timeout: 30_000 });
    await agent.assert('The Diagnostics tab shows a boot section and a health section with history.');

    await openServerTab(app, screen, DISCOVERED_SERVER, 'jobs');
    await screen
      .getByRole('navigation', 'Jobs')
      .getByRole('button', /^InventoryCollection job /)
      .first()
      .tap();
    await agent.assert('The selected job shows its steps and the log output of a step.');

    await openServerTab(app, screen, DISCOVERED_SERVER, 'discovery-runs');
    await agent.assert('The Discovery Runs tab lists at least one discovery run with its status.');

    await openServerTab(app, screen, DISCOVERED_SERVER, 'test-runs');
    await expect(screen.getByText(/GPU Burn|GpuBurnIn/i).first()).toBeVisible({ timeout: 30_000 });
    await agent.assert('The Test Runs tab lists GPU burn-in and NCCL performance runs with their status and duration.');
  },
);
