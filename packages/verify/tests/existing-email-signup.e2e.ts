// Proves: on the auth-bypass stack, signing up with a registered email is refused on the form, signs no one in, and leaves the account unchanged.
// Setup: seeded owner's email with a different password; the owner account is not changed.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { expectBrowserSession, OWNER_EMAIL, OWNER_PASSWORD, passwordSignsIn, TEST_PASSWORD } from '../support/auth.js';

test(
  'signing up with a registered email is refused and does not change the account',
  { timeout: 180_000 },
  async ({ app, agent, screen, browser }) => {
    await app.open('/auth/signup');
    await expect(screen.getByRole('button', 'Sign Up')).toBeVisible();

    await agent.act(
      'Sign up with first name Verify, last name User, the given email, and the given password. Stop when the page shows an error.',
      { params: { email: OWNER_EMAIL, password: secrets.get('test-password') } },
    );
    await expect(browser).toHaveURL(/\/auth\/signup/);
    await agent.assert('The page says an account with this email already exists.');
    await expectBrowserSession(browser, null);

    expect(await passwordSignsIn(OWNER_EMAIL, OWNER_PASSWORD)).toBe(true);
    expect(await passwordSignsIn(OWNER_EMAIL, TEST_PASSWORD)).toBe(false);
  },
);
