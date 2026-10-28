// Proves: an API key only reaches the organization it was created in, even when its owner belongs to another.
// Setup: a fresh user owns two new organizations with a webhook each; everything is removed afterwards.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { activeOrganizationIdWithKey, keyStatus, webhookIdsWithKey, withTenants } from '../support/tenants.js';

test('an api key only reaches the organization it was created in', async () => {
  await withTenants(async (newTenant) => {
    const home = await newTenant('home');
    const away = await home.addOrganization('away');
    const awayWebhook = await away.createWebhook();
    await home.activate();
    const homeWebhook = await home.createWebhook();
    const { key } = await home.createApiKey();

    expect(await activeOrganizationIdWithKey(key)).toBe(home.organization.id);
    expect(await webhookIdsWithKey(key)).toEqual([homeWebhook.id]);
    expect(await keyStatus(key, 'GET', `/api/v1/organizations/webhooks/${awayWebhook.id}`)).toBe(404);

    expect(await keyStatus(key, 'POST', `/api/v1/organizations/${away.organization.id}/set-active`, {})).toBe(401);
    expect(await activeOrganizationIdWithKey(key)).toBe(home.organization.id);
  });
});
