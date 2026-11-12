// Proves: the 6-digit code from the verification email verifies a new account's address.
// Setup: creates a fresh unverified user over the API; the sim skips the sign-up mail, so the test requests the code and reads it from mailpit.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { createUser, isEmailVerified, latestVerificationCode, sendVerificationCode } from '../support/auth.js';

test('a new user verifies their email with the emailed code', { timeout: 240_000 }, async () => {
  const { user, api } = await createUser();
  expect(await isEmailVerified(user)).toBe(false);

  await sendVerificationCode(user.email);
  const otp = await latestVerificationCode(user.email);
  const response = await api.request('POST', '/api/v1/auth/email-otp/verify-email', { email: user.email, otp });
  expect(response.status).toBe(200);
  expect(await isEmailVerified(user)).toBe(true);
});
