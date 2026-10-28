// Proves: a new API key's secret is shown once when it is created and not again on its details page.
// Setup: a fresh user and organization; the key is deleted afterwards. Locators create the key so no cached step records it.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { apiKeyRequest, emailOf, signIn } from '../support/auth.js';
import { expectActiveOrganization } from '../support/organizations.js';
import { withTenants } from '../support/tenants.js';

const FULL_KEY = /brk_[A-Za-z0-9]{20,}/;
const KEY_PREVIEW = /^brk_[A-Za-z0-9]{0,8}…$/;

test(
  'a new api key is shown once and not on its details page',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withTenants(async (newTenant) => {
      const tenant = await newTenant('keys');
      await signIn(app, screen, tenant.email, secrets.get('test-password'));
      await expectActiveOrganization(screen, tenant.organization.name);
      await app.open('/organizations/api-keys');

      const name = `key${Date.now().toString(36)}`;
      await screen.getByRole('link', 'Create Your First Key').tap();
      await screen.getByLabel('Name').fill(name);
      await screen.getByRole('button', 'Create Key').tap();
      await expect(screen.getByRole('heading', 'API Key Created')).toBeVisible({ timeout: 30_000 });
      const shown = screen.getByText(FULL_KEY);
      await expect(shown).toBeVisible();
      await agent.assert('A dialog says the API key was created and warns it will not be shown again.');
      const me = await apiKeyRequest((await shown.textContent()) ?? '', 'GET', '/api/v1/me');
      expect(me.status).toBe(200);
      expect(emailOf(me.body)).toBe(tenant.email);

      await screen.getByRole('button', 'Done').tap();
      await screen.getByText(name).tap();
      await expect(screen.getByRole('heading', name)).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByText(KEY_PREVIEW)).toBeVisible();
      await agent.assert('A panel shows details of the API key, such as who created it and when it expires.');
      await expect(screen.getByText(FULL_KEY)).toHaveCount(0);
    });
  },
);
