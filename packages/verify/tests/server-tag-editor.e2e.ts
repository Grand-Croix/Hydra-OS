// Proves: adding a tag in a server's header tag editor and saving shows its chip on the server and lists the server on the tag's Device tab.
// Setup: the seeded supplier Owner, a freshly named org tag, and a SQL-seeded server, all removed afterwards.
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { signIn } from '../support/auth.js';
import { createTag, objectTagNames, withHardware } from '../support/hardware.js';
import { expectAppShell, ownerApi } from '../support/organizations.js';

test(
  "a tag saved in a server's header shows on the server and on the tag's device tab",
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withHardware(async (fixtures) => {
      const owner = await ownerApi();
      const tag = await createTag(owner, fixtures.name('server tag'));
      const server = await fixtures.seedServer();
      const credential = credentials.user('owner');
      await signIn(app, screen, credential.username, credential.password);
      await expectAppShell(screen);

      await app.open(`/dcim/servers/${server.id}`);
      await screen.getByRole('combobox').filter({ hasText: '+ Add tag' }).tap({ timeout: 30_000 });
      await screen.getByRole('option', tag.name).tap();
      await screen.getByRole('button', 'Save', { exact: true }).tap();
      await expect(screen.getByText('Tags saved')).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('button', `Remove tag ${tag.name}`)).toBeVisible();
      await expect(screen.getByRole('button', 'Save', { exact: true })).toHaveCount(0);
      await agent.assert(`The server header shows a ${tag.name} tag chip with nothing left to save.`);
      expect(await objectTagNames(owner, 'DEVICE', server.id)).toEqual([tag.name]);

      await app.open(`/tags/${tag.id}/objects/DEVICE`);
      await expect(screen.getByRole('row').filter({ hasText: server.name })).toBeVisible({ timeout: 30_000 });
    });
  },
);
