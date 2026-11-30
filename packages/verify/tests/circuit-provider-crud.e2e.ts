// Proves: the instance operator can create, edit and delete a provider and one of its provider networks, and the provider's Networks tab lists the network.
// Setup: a fresh Admin of the operator org "Hydra OS Org"; records are uniquely named and removed afterwards.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { freshName, pickOption, removeNamed, slugOf, withOrgMember } from '../support/circuits.js';
import { signInToApp, statusOf } from '../support/team.js';

test(
  'the operator creates, edits and deletes a provider and a provider network',
  { timeout: 420_000 },
  async ({ app, agent, screen, browser }) => {
    await withOrgMember('operator', 'admin', async (admin) => {
      const provider = freshName('provider');
      const network = freshName('network');
      try {
        await signInToApp(app, screen, admin.user.email, secrets.get('test-password'));
        await app.open('/circuits/providers');
        await screen.getByRole('link', 'Create Provider').tap();
        await screen.getByLabel('Name').fill(provider);
        await screen.getByLabel('Slug').fill(slugOf(provider));
        await screen.getByRole('button', 'Create Provider').tap();
        await expect(browser).toHaveURL(/\/circuits\/providers$/, { timeout: 30_000 });
        await screen.getByRole('link', provider).tap();
        await expect(screen.getByRole('heading', provider)).toBeVisible({ timeout: 30_000 });
        const providerUrl = await browser.url();

        await screen.getByRole('link', 'Edit', { exact: true }).tap();
        await screen.getByLabel('Description').fill('Verified carrier');
        await screen.getByRole('button', 'Save Changes').tap();
        await expect(screen.getByText('Verified carrier', { exact: true })).toHaveCount(2, { timeout: 30_000 });

        await app.open('/circuits/provider-networks/create');
        await screen.getByLabel('Name').fill(network);
        await pickOption(screen, 'Provider', provider);
        await screen.getByRole('button', 'Create Provider Network').tap();
        await expect(screen.getByRole('heading', network)).toBeVisible({ timeout: 30_000 });
        await screen.getByRole('main').getByRole('link', 'Edit', { exact: true }).first().tap();
        await screen.getByLabel('Description').fill('Verified backbone');
        await screen.getByRole('button', 'Save Changes').tap();
        await expect(screen.getByText('Verified backbone').first()).toBeVisible({ timeout: 30_000 });

        await app.open(`${new URL(providerUrl).pathname}/networks`);
        await expect(screen.getByRole('link', network)).toBeVisible({ timeout: 30_000 });
        await agent.assert(`The provider's Networks tab lists ${network}.`);

        await screen.getByRole('link', network).tap();
        await screen.getByRole('main').getByRole('link', 'Delete', { exact: true }).tap();
        await screen.getByRole('button', 'Delete Provider Network').tap();
        await expect(browser).toHaveURL(/\/circuits\/provider-networks$/, { timeout: 30_000 });

        await app.open(new URL(providerUrl).pathname);
        await screen.getByRole('main').getByRole('link', 'Delete', { exact: true }).tap();
        await screen.getByRole('button', 'Delete Provider').tap();
        await expect(browser).toHaveURL(/\/circuits\/providers$/, { timeout: 30_000 });
        const providerId = new URL(providerUrl).pathname.split('/').pop() ?? '';
        expect(await statusOf(admin.api, 'GET', `/api/v1/circuits/providers/${providerId}`)).toBe(404);
      } finally {
        await removeNamed(admin.api, '/api/v1/circuits/provider-networks', network);
        await removeNamed(admin.api, '/api/v1/circuits/providers', provider);
      }
    });
  },
);
