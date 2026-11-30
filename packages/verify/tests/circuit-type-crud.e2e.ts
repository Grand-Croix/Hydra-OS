// Proves: the instance operator can create, edit and delete a circuit type.
// Setup: a fresh Admin of the operator org "Hydra OS Org"; the type is uniquely named and removed afterwards.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { freshName, removeNamed, slugOf, withOrgMember } from '../support/circuits.js';
import { signInToApp, statusOf } from '../support/team.js';

test(
  'the operator creates, edits and deletes a circuit type',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    await withOrgMember('operator', 'admin', async (admin) => {
      const type = freshName('type');
      try {
        await signInToApp(app, screen, admin.user.email, secrets.get('test-password'));
        await app.open('/circuits/circuit-types');
        await screen.getByRole('link', 'Create Circuit Type').tap();
        await screen.getByLabel('Name').fill(type);
        await screen.getByLabel('Slug').fill(slugOf(type));
        await screen.getByRole('button', 'Create Circuit Type').tap();
        await expect(browser).toHaveURL(/\/circuits\/circuit-types$/, { timeout: 30_000 });
        await screen.getByRole('link', type).tap();
        await expect(screen.getByRole('heading', type)).toBeVisible({ timeout: 30_000 });
        const typeId = new URL(await browser.url()).pathname.split('/').pop() ?? '';

        await screen.getByRole('link', 'Edit', { exact: true }).tap();
        await screen.getByLabel('Description').fill('Verified dark fiber');
        await screen.getByRole('button', 'Save Changes').tap();
        await expect(screen.getByText('Verified dark fiber', { exact: true })).toHaveCount(2, { timeout: 30_000 });
        await agent.assert(`The circuit type page shows ${type} with the description "Verified dark fiber".`);

        await screen.getByRole('main').getByRole('link', 'Delete', { exact: true }).tap();
        await screen.getByRole('button', 'Delete Circuit Type').tap();
        await expect(browser).toHaveURL(/\/circuits\/circuit-types$/, { timeout: 30_000 });
        expect(await statusOf(admin.api, 'GET', `/api/v1/circuits/circuit-types/${typeId}`)).toBe(404);
      } finally {
        await removeNamed(admin.api, '/api/v1/circuits/circuit-types', type);
      }
    });
  },
);
