// Proves: an Owner creates, views, edits and deletes an org tag, a duplicate name is refused, and a global tag is read-only.
// Setup: the seeded supplier Owner, freshly named tags, and a SQL-seeded global tag, all removed afterwards.
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { signIn } from '../support/auth.js';
import { tagsNamed, withHardware } from '../support/hardware.js';
import { expectAppShell, ownerApi } from '../support/organizations.js';
import { statusOf } from '../support/team.js';

test(
  'an owner manages an org tag, a duplicate name is refused, and global tags are read-only',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withHardware(async (fixtures) => {
      const owner = await ownerApi();
      const name = fixtures.name('tag');
      const renamed = fixtures.name('tag renamed');
      const global = await fixtures.seedGlobalTag('global tag');
      const credential = credentials.user('owner');
      await signIn(app, screen, credential.username, credential.password);
      await expectAppShell(screen);

      await app.open('/tags/create');
      await screen.getByLabel('Name').fill(name);
      await screen.getByRole('button', 'Create Tag').tap();
      await expect(screen.getByText('Tag created')).toBeVisible({ timeout: 30_000 });
      const [created] = await tagsNamed(owner, name);
      if (!created) throw new Error('the tag was not created');

      await app.open('/tags/create');
      await screen.getByLabel('Name').fill(name);
      await screen.getByRole('button', 'Create Tag').tap();
      await expect(screen.getByText('A tag with this name or slug already exists in the organization')).toBeVisible({
        timeout: 30_000,
      });
      expect(await tagsNamed(owner, name)).toEqual([created]);

      await app.open(`/tags/${created.id}`);
      await expect(screen.getByText(`Slug: ${created.slug}`)).toBeVisible({ timeout: 30_000 });
      await agent.assert(`The ${name} tag page marks it as an Organization tag with edit and delete actions.`);
      await app.open(`/tags/${created.id}/edit`);
      await expect(screen.getByLabel('Name')).toHaveValue(name, { timeout: 30_000 });
      await screen.getByLabel('Name').fill(renamed);
      await screen.getByRole('button', 'Save Changes').tap();
      await expect(screen.getByText('Tag updated')).toBeVisible({ timeout: 30_000 });
      expect((await tagsNamed(owner, renamed)).map((tag) => tag.id)).toEqual([created.id]);

      await app.open(`/tags/${created.id}/delete`);
      await screen.getByRole('button', 'Delete Tag').tap();
      await expect(screen.getByText('Tag deleted')).toBeVisible({ timeout: 30_000 });
      expect(await tagsNamed(owner, renamed)).toEqual([]);

      await app.open(`/tags/${global.id}`);
      await expect(screen.getByText(`Slug: ${global.slug}`)).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByText('Global', { exact: true })).toBeVisible();
      await expect(screen.getByRole('link', 'Edit')).toHaveCount(0);
      await expect(screen.getByRole('link', 'Delete')).toHaveCount(0);
      await agent.assert(`The ${global.name} tag is marked Global and offers no edit or delete action.`);
      expect(await statusOf(owner, 'PATCH', `/api/v1/tags/${global.id}`, { name: renamed })).toBe(404);
      expect(await statusOf(owner, 'DELETE', `/api/v1/tags/${global.id}`, {})).toBe(404);
      expect(await tagsNamed(owner, global.name)).toEqual([global]);
    });
  },
);
