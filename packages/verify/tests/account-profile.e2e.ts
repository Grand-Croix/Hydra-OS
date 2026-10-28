// Proves: /account opens the profile page with the user's email shown and the first and last name prefilled.
// Setup: creates a fresh user with its own organization each run.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createMember } from '../support/account.js';
import { signIn } from '../support/auth.js';
import { expectAppShell } from '../support/organizations.js';

test(
  'the account page opens the profile with the email shown and the name prefilled',
  { timeout: 240_000 },
  async ({ app, agent, screen, browser }) => {
    const { user } = await createMember('profile');
    await signIn(app, screen, user.email, secrets.get('test-password'));
    await expectAppShell(screen);

    await app.open('/account');
    await expect(browser).toHaveURL(/\/account\/profile$/, { timeout: 30_000 });
    await expect(screen.getByText(user.email)).toBeVisible();
    await expect(screen.getByLabel('First Name')).toHaveValue('Verify');
    await expect(screen.getByLabel('Last Name')).toHaveValue('User');
    await agent.assert('The User Profile tab of Account Settings is showing.');
  },
);
