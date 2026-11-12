// Proves: a Member can create a tag but sees no edit or delete action on it, and the API refuses both.
// Setup: a fresh user who joins the seeded supplier org as Member; the tag is freshly named and removed afterwards.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { tagsNamed, withHardware, withSupplierTeammate } from '../support/hardware.js';
import { signInToApp, statusOf } from '../support/team.js';

test('a member creates a tag but cannot edit or delete it', { timeout: 300_000 }, async ({ app, agent, screen }) => {
  await withHardware(async (fixtures) => {
    await withSupplierTeammate('member', async (member) => {
      const name = fixtures.name('member tag');
      await signInToApp(app, screen, member.user.email, secrets.get('test-password'));

      await app.open('/tags/create');
      await screen.getByLabel('Name').fill(name);
      await screen.getByRole('button', 'Create Tag').tap();
      await expect(screen.getByText('Tag created')).toBeVisible({ timeout: 30_000 });
      const [created] = await tagsNamed(member.api, name);
      if (!created) throw new Error('the member could not create a tag');

      await app.open(`/tags/${created.id}`);
      await expect(screen.getByText(`Slug: ${created.slug}`)).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('link', 'Edit')).toHaveCount(0);
      await expect(screen.getByRole('link', 'Delete')).toHaveCount(0);
      await agent.assert(`The ${name} tag page offers the member no edit or delete action.`);

      expect(await statusOf(member.api, 'PATCH', `/api/v1/tags/${created.id}`, { name: `${name} edited` })).toBe(403);
      expect(await statusOf(member.api, 'DELETE', `/api/v1/tags/${created.id}`, {})).toBe(403);
      expect(await tagsNamed(member.api, name)).toEqual([created]);
    });
  });
});
