// Proves: a list page's tag filter narrows the prefix list to the prefixes carrying that tag.
// Setup: the seeded supplier Owner and a freshly named org tag assigned to one seeded prefix, removed afterwards.
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { signIn } from '../support/auth.js';
import { assignTag, createTag, supplierPrefixes, withHardware } from '../support/hardware.js';
import { expectAppShell, ownerApi } from '../support/organizations.js';

test(
  'the tag filter narrows the prefix list to tagged prefixes',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withHardware(async (fixtures) => {
      const owner = await ownerApi();
      const [tagged, untagged] = await supplierPrefixes(owner);
      if (!tagged || !untagged) throw new Error('the seeded supplier needs two prefixes');
      const tag = await createTag(owner, fixtures.name('prefix tag'));
      await assignTag(owner, tag.id, 'PREFIX', tagged.id);
      const credential = credentials.user('owner');
      await signIn(app, screen, credential.username, credential.password);
      await expectAppShell(screen);

      await app.open('/ipam/prefixes');
      const untaggedRow = screen.getByRole('row').filter({ hasText: untagged.prefix });
      await expect(untaggedRow).toBeVisible({ timeout: 30_000 });
      await screen.getByRole('button', 'Filter by tag').tap();
      const option = screen.getByRole('option', { name: tag.name, exact: false });
      await option.tap();
      await option.press('Escape');

      await expect(untaggedRow).toHaveCount(0, { timeout: 30_000 });
      await expect(screen.getByRole('row').filter({ hasText: tagged.prefix })).toBeVisible();
      await agent.assert(`The prefix list is filtered by the ${tag.name} tag and shows only ${tagged.prefix}.`);
    });
  },
);
