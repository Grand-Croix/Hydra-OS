// Proves: an API key can read data as its owner but cannot change the password or turn on two-factor.
// Setup: creates a temporary API key for the seeded owner over the API and deletes it afterwards.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { apiKeyRequest, emailOf, OWNER_EMAIL, withOwnerApiKey } from '../support/auth.js';

test('an api key cannot change the password or enable two-factor', async () => {
  await withOwnerApiKey(async (key) => {
    const me = await apiKeyRequest(key, 'GET', '/api/v1/me');
    expect(me.status).toBe(200);
    expect(emailOf(me.body)).toBe(OWNER_EMAIL);

    const changePassword = await apiKeyRequest(key, 'POST', '/api/v1/auth/change-password', {
      currentPassword: 'not-the-owner-password',
      newPassword: 'another-password-value',
    });
    expect(changePassword.status).toBe(401);

    const enableTwoFactor = await apiKeyRequest(key, 'POST', '/api/v1/auth/two-factor/enable', {
      password: 'not-the-owner-password',
    });
    expect(enableTwoFactor.status).toBe(401);
  });
});
