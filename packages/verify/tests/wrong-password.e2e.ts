// Proves: a wrong password is refused with a clear message and creates no session.
// Setup: seeded owner's email with a wrong password; the owner account is not changed.
import { test } from '@e2e-dev/web';
import { secrets } from 'e2e';
import { expectBrowserSession, OWNER_EMAIL, signIn } from '../support/auth.js';

test(
  'a wrong password is refused and does not sign in',
  { timeout: 180_000 },
  async ({ app, agent, screen, browser }) => {
    await signIn(app, screen, OWNER_EMAIL, secrets.get('wrong-password'));
    await agent.assert('The message "Invalid email or password" is showing.');
    await expectBrowserSession(browser, null);
  },
);
