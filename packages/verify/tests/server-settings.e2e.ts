// Proves: a server's nickname, iPXE target, Live OS and eco mode set in Settings persist, and Metadata shows its ids and timestamps.
// Setup: a SQL-seeded supplier server in the sim zone.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { ownerApi } from '../support/organizations.js';
import { liveOsOptions, openServerTab, readServer, signInAsOwner, withServer } from '../support/servers.js';

test(
  'server info edits persist and metadata shows the ids and timestamps',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withServer({ label: 'settings' }, async (server) => {
      const owner = await ownerApi();
      const liveOs = (await liveOsOptions(owner)).at(-1);
      if (!liveOs) throw new Error('the sim zone offers no live os to choose');
      const nickname = `Verify ${server.id.slice(0, 6)}`;

      await signInAsOwner(app, screen);
      await openServerTab(app, screen, server.id, 'settings');
      await screen.getByLabel('Nickname').fill(nickname);
      await screen.getByRole('combobox', 'iPXE boot target').tap();
      await screen.getByRole('option', 'SNP Only').tap();
      await screen.getByRole('combobox', 'Live OS').tap();
      await screen.getByRole('option', liveOs.name).tap();
      await screen.getByRole('switch', 'Eco Mode').check();
      await screen.getByRole('button', 'Save').tap();
      await expect(screen.getByText('Settings updated')).toBeVisible({ timeout: 30_000 });

      const saved = await readServer(owner, server.id);
      expect(saved.dcim.nickname).toBe(nickname);
      expect(saved.ipxeBuildTarget).toBe('SNPONLY');
      expect(saved.liveOs).toBe(liveOs.slug);
      expect(saved.ecoMode).toBe(true);

      await browser.reload();
      await expect(screen.getByLabel('Nickname')).toHaveValue(nickname, { timeout: 30_000 });
      await expect(screen.getByRole('combobox', 'Live OS')).toContainText(liveOs.name);
      await expect(screen.getByRole('switch', 'Eco Mode')).toBeChecked();

      await openServerTab(app, screen, server.id, 'metadata');
      await expect(screen.getByText(server.id).first()).toBeVisible({ timeout: 30_000 });
      await agent.assert(
        "Metadata shows the server's id, its zone and supplier ids, and created and updated timestamps.",
      );
    });
  },
);
