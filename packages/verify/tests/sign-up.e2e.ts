// Proves: a new person can sign up and is signed in on the two-factor setup step.
// Setup: creates a fresh user each run. Local simulation skips email verification.
import { test } from '@e2e-dev/web';
import { expect, secrets, unique } from 'e2e';
import { expectBrowserSession, freshEmail } from '../support/auth.js';

test(
  'a new user signs up and reaches two-factor setup',
  { timeout: 180_000 },
  async ({ app, agent, screen, browser }) => {
    const email = freshEmail('signup');
    await app.open('/auth/signup');
    await expect(screen.getByRole('button', 'Sign Up')).toBeVisible();

    await agent.act(
      'Sign up with first name Verify, last name User, the given email, and the given password. Stop on the two-factor setup page.',
      { params: { email: unique(email), password: secrets.get('test-password') } },
    );
    await expect(browser).toHaveURL(/\/auth\/setup-two-factor/);
    await agent.assert('Two-factor setup is asking to confirm the password.');
    await expectBrowserSession(browser, email);
  },
);
