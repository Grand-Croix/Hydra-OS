// Proves: a new account's email is verified with the 6-digit code from the verification email.
// Setup: creates a fresh unverified user; the test sends the code (sim skips it at signup) and reads it from mailpit.
import { test } from '@e2e-dev/web';
import { expect, secrets, unique } from 'e2e';
import {
  createUser,
  enterCode,
  isEmailVerified,
  latestVerificationCode,
  sendVerificationCode,
} from '../support/auth.js';

test(
  'a new user verifies their email with the emailed code',
  { timeout: 240_000 },
  async ({ app, agent, screen, browser }) => {
    const { user } = await createUser();
    expect(await isEmailVerified(user)).toBe(false);

    await app.open('/auth/signup');
    await expect(screen.getByRole('button', 'Sign Up')).toBeVisible();
    await agent.act(
      'Sign up with first name Verify, last name User, the given email, and the given password. Stop when the page asks for a verification code.',
      { params: { email: unique(user.email), password: secrets.get('test-password') } },
    );
    await expect(browser).toHaveURL(/\/auth\/verify-email/);
    await agent.assert('The page says a 6-digit code was sent to the email address.');

    await sendVerificationCode(user.email);
    await enterCode(screen, await latestVerificationCode(user.email));
    await expect(browser).toHaveURL(/\/auth\/setup-two-factor/, { timeout: 30_000 });
    expect(await isEmailVerified(user)).toBe(true);
  },
);
