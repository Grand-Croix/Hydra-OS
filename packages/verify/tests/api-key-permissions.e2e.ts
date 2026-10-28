// Proves: an API key limited to reading webhooks can read them but can't write or read anything else.
// Setup: a fresh user and organization with one webhook; the key and webhook are removed afterwards.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { keyStatus, webhookIdsWithKey, withTenants } from '../support/tenants.js';

test('an api key limited to reading webhooks cannot write or read anything else', async () => {
  await withTenants(async (newTenant) => {
    const tenant = await newTenant('scoped');
    const webhook = await tenant.createWebhook();
    const { key, permissions } = await tenant.createApiKey({ permissions: ['webhook:read'] });
    expect(permissions).toEqual(['webhook:read']);

    expect(await webhookIdsWithKey(key)).toEqual([webhook.id]);
    expect(await keyStatus(key, 'DELETE', `/api/v1/organizations/webhooks/${webhook.id}`, {})).toBe(403);
    expect(await keyStatus(key, 'GET', '/api/v1/sshkeys/organization')).toBe(403);
    expect(await keyStatus(key, 'GET', '/api/v1/organizations/api-keys')).toBe(403);
    expect(await keyStatus(key, 'POST', '/api/v1/organizations/api-keys', { name: 'escalated' })).toBe(403);
    expect(await webhookIdsWithKey(key)).toEqual([webhook.id]);
  });
});
