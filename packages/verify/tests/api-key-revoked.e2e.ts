// Proves: an API key stops working once it expires, and a deleted key is refused straight away.
// Setup: a fresh organization creates two keys; the one-day key's expiry is moved into the past in the database.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { expireApiKey, keyStatus, withTenants } from '../support/tenants.js';

test('an expired or deleted api key is refused', async () => {
  await withTenants(async (newTenant) => {
    const tenant = await newTenant('revoked');
    const expiring = await tenant.createApiKey({ expiresInDays: 1 });
    expect(Date.parse(expiring.expiresAt ?? '')).toBeGreaterThan(Date.now() + 23 * 60 * 60 * 1000);
    expect(await keyStatus(expiring.key, 'GET', '/api/v1/me')).toBe(200);
    await expireApiKey(expiring.id);
    expect(await keyStatus(expiring.key, 'GET', '/api/v1/me')).toBe(401);

    const deleted = await tenant.createApiKey();
    expect(await keyStatus(deleted.key, 'GET', '/api/v1/me')).toBe(200);
    await tenant.deleteApiKey(deleted.id);
    expect(await keyStatus(deleted.key, 'GET', '/api/v1/me')).toBe(401);
  });
});
