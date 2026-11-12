// Proves: a server's Overview shows its discovered compute, storage and network, and Collect starts an inventory collection job.
// Setup: a SQL-seeded supplier server with a CPU, memory, one SSD and an IPv4 address.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { CPU_MODEL, openServerTab, signInAsOwner, withServer } from '../support/servers.js';

test(
  "a server's overview shows its hardware and collect starts a discovery run",
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withServer({ label: 'overview' }, async (server) => {
      await signInAsOwner(app, screen);
      await openServerTab(app, screen, server.id, '');
      await expect(screen.getByText(CPU_MODEL)).toBeVisible();
      await expect(screen.getByText('128 GB')).toBeVisible();
      await expect(screen.getByText('1x 40 GB SSD')).toBeVisible();
      await expect(screen.getByText(server.ipv4).first()).toBeVisible();
      await expect(screen.getByText(server.mac)).toBeVisible();
      await agent.assert(
        'The overview has Compute, Storage and Networking cards showing the CPU and memory, one SSD, and an IPv4 and MAC address.',
      );

      await screen.getByRole('button', 'Collect').tap();
      await expect(screen.getByText('Discovery collection started')).toBeVisible({ timeout: 30_000 });
      await openServerTab(app, screen, server.id, 'jobs');
      await agent.assert('The jobs console lists an inventory collection job for this server.');
    });
  },
);
