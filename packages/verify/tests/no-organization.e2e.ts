// Proves: a signed-in user who belongs to no organization is sent to onboarding, even from a link into the app.
// Setup: creates a fresh user each run with no organization.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createUser, signIn } from '../support/auth.js';

test(
  'a signed-in user without an organization is sent to onboarding',
  { timeout: 180_000 },
  async ({ app, agent, screen, browser }) => {
    const { user } = await createUser();
    await signIn(app, screen, user.email, secrets.get('test-password'));
    await expect(browser).toHaveURL(/\/onboarding\/organization/, { timeout: 30_000 });
    await expect(screen.getByRole('button', 'Create Organization')).toBeVisible();
    await agent.assert('The page asks the user to create an organization, and no app sidebar is showing.');

    await app.open('/deployments');
    await expect(browser).toHaveURL(/\/onboarding\/organization/, { timeout: 30_000 });
  },
);
