// Proves: onboarding refuses a blank or over-100-character organization name with a clear message, and accepts 100.
// Setup: creates a fresh user each run with no organization.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createUser, signIn } from '../support/auth.js';
import { freshOrganizationName, memberships, submitOrganizationName } from '../support/organizations.js';

test(
  'a blank or over-100-character organization name is refused with a clear message',
  { timeout: 240_000 },
  async ({ app, agent, screen, browser }) => {
    const { user, api } = await createUser();
    await signIn(app, screen, user.email, secrets.get('test-password'));
    await expect(browser).toHaveURL(/\/onboarding\/organization/, { timeout: 30_000 });

    await submitOrganizationName(screen, '   ');
    await agent.assert('The message "Organization name is required" is showing.');
    await submitOrganizationName(screen, 'x'.repeat(101));
    await agent.assert('The message "Organization name must be at most 100 characters" is showing.');
    expect(await memberships(api)).toEqual([]);

    await submitOrganizationName(screen, freshOrganizationName('limit').padEnd(100, 'x'));
    await expect(browser).toHaveURL(/\/deployments/, { timeout: 30_000 });
  },
);
