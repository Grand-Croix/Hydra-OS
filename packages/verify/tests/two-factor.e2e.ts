// Proves: a user can turn on authenticator-app two-factor, and sign-in then rejects a wrong code and accepts a valid one.
// Setup: creates a fresh user each run; codes are computed from the key shown on screen.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createUser, enterCode, expectBrowserSession, readTotpKey, signIn, totp, wrongTotp } from '../support/auth.js';

test(
  'two-factor rejects a wrong code and accepts a valid one',
  { timeout: 420_000 },
  async ({ app, agent, screen, browser }) => {
    const { user } = await createUser();
    const password = secrets.get('test-password');
    await signIn(app, screen, user.email, password);
    await expect(browser).toHaveURL(/\/onboarding\/organization/, { timeout: 30_000 });
    await expectBrowserSession(browser, user.email);

    await app.open('/auth/setup-two-factor');
    await expect(screen.getByRole('button', 'Continue')).toBeVisible();
    await agent.act(
      'Enter the given secret as the password and continue. Stop when the manual entry option is showing.',
      {
        params: { password },
      },
    );
    await agent.assert('The page offers a manual entry key.');
    await agent.act('Reveal the manual entry key. Stop when the key is showing.');
    const key = await readTotpKey(screen);
    await enterCode(screen, totp(key));
    await agent.assert('Backup codes are showing.');

    await app.clearState();
    await signIn(app, screen, user.email, password);
    await expect(browser).toHaveURL(/\/auth\/two-factor/, { timeout: 30_000 });
    await enterCode(screen, wrongTotp(key));
    await agent.assert('The page shows "Invalid code".');
    await enterCode(screen, totp(key));
    await expect(browser).toHaveURL(/\/onboarding\/organization/, { timeout: 30_000 });
  },
);
