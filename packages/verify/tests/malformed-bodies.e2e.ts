// Proves: malformed, mistyped and oversized request bodies get 400 or 413, never a 500.
// Setup: a fresh user and organization for the signed-in endpoint; sign-in is called without a session.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { createApi } from '../support/auth.js';
import { withTenants } from '../support/tenants.js';

const OVERSIZED = JSON.stringify({ name: 'x'.repeat(2_000_000) });

test('malformed or oversized request bodies get 400 or 413', async () => {
  await withTenants(async (newTenant) => {
    const { api } = await newTenant('bodies');
    const anonymous = createApi();
    const keys = '/api/v1/organizations/api-keys';
    const signIn = '/api/v1/auth/sign-in/email';

    expect({
      brokenJson: (await api.requestText('POST', keys, '{"name": ')).status,
      wrongType: (await api.request('POST', keys, { name: 42 })).status,
      arrayBody: (await api.request('POST', keys, ['name'])).status,
      oversized: (await api.requestText('POST', keys, OVERSIZED)).status,
      signInBrokenJson: (await anonymous.requestText('POST', signIn, '{"email": ')).status,
      signInOversized: (await anonymous.requestText('POST', signIn, OVERSIZED)).status,
    }).toEqual({
      brokenJson: 400,
      wrongType: 400,
      arrayBody: 400,
      oversized: 413,
      signInBrokenJson: 400,
      signInOversized: 413,
    });
  });
});
