// Proves: a new first and last name saves and survives a reload, while an empty or blank name is refused.
// Setup: creates a fresh user with its own organization each run.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createMember, profile } from '../support/account.js';
import { signIn } from '../support/auth.js';
import { expectAppShell } from '../support/organizations.js';

test(
  'a new name saves and survives a reload, and an empty or blank name is refused',
  { timeout: 300_000 },
  async ({ app, screen, browser }) => {
    const { user, api } = await createMember('rename');
    await signIn(app, screen, user.email, secrets.get('test-password'));
    await expectAppShell(screen);
    await app.open('/account/profile');
    await expect(screen.getByLabel('First Name')).toHaveValue('Verify');

    await screen.getByLabel('First Name').fill('Ada');
    await screen.getByLabel('Last Name').fill('Lovelace');
    await screen.getByRole('button', 'Save Changes').tap();
    await expect(screen.getByText('Profile updated successfully')).toBeVisible();
    await browser.reload();
    await expect(screen.getByLabel('First Name')).toHaveValue('Ada');
    await expect(screen.getByLabel('Last Name')).toHaveValue('Lovelace');

    for (const blank of ['', '   ']) {
      await screen.getByLabel('First Name').fill(blank);
      await screen.getByRole('button', 'Save Changes').tap();
      await expect(screen.getByText('First name is required')).toBeVisible();
    }
    await screen.getByLabel('First Name').fill('Ada');
    await screen.getByLabel('Last Name').fill(' ');
    await screen.getByRole('button', 'Save Changes').tap();
    await expect(screen.getByText('Last name is required')).toBeVisible();

    expect(await profile(api)).toEqual({ email: user.email, firstName: 'Ada', lastName: 'Lovelace' });
  },
);
