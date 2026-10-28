// Proves: a forgotten password can be reset from the emailed link; the old password and old sessions stop working.
// Setup: creates a fresh user each run; reads the reset email from mailpit.
import { test } from '@e2e-dev/web';
import { expect, secrets, unique } from 'e2e';
import { createUser, latestResetLink, passwordSignsIn, RESET_PASSWORD, sessionEmail } from '../support/auth.js';

test(
  'a password reset replaces the old password and signs out the previous session',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    const { user, api: earlierSession } = await createUser();
    expect(await sessionEmail(earlierSession)).toBe(user.email);

    await app.open('/auth/forgot-password');
    await expect(screen.getByRole('button', 'Send Reset Link')).toBeVisible();
    await agent.act('Request a password reset for the given email. Stop when the page says to check your email.', {
      params: { email: unique(user.email) },
    });
    await agent.assert('The page says to check your email for reset instructions.');

    await app.open(await latestResetLink(user.email));
    await expect(screen.getByRole('button', 'Reset Password')).toBeVisible();
    await agent.act(
      'Enter the given secret in both password fields and submit the reset form. Stop when the reset succeeds.',
      {
        params: { password: secrets.get('reset-password') },
      },
    );
    await agent.assert('The page says the password was reset.');

    expect(await sessionEmail(earlierSession)).toBeNull();
    expect(await passwordSignsIn(user.email, user.password)).toBe(false);
    expect(await passwordSignsIn(user.email, RESET_PASSWORD)).toBe(true);
  },
);
